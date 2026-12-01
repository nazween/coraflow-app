import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import { SEARCH_DEBOUNCE_MS } from '../hooks';
import { UserLogScreen } from '../screens/UserLogScreen';
import { ADMIN_CAPS, installActivityLogRoutes, userLog } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

function listRequests(server: FakeServer) {
  return server.requests('GET /admin/activity-log');
}

function seed(count: number) {
  return Array.from({ length: count }, (_, i) => userLog(i + 1));
}

async function open(server: FakeServer, options: { caps?: string[]; session?: 'admin' | 'employee' } = {}) {
  return renderWithApp(<UserLogScreen />, { session: options.session ?? 'admin', caps: options.caps ?? ADMIN_CAPS, server });
}

describe('UserLogScreen', () => {
  it('lists the rows newest first, each with two lines and a pill for what was done', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: [userLog(1), userLog(2), userLog(3)] });
    await open(server);

    expect(await screen.findByText('Test Person 03')).toBeTruthy();
    const ids = screen.getAllByTestId(/^user-log-row-/).map((node) => node.props.testID);
    expect(ids).toEqual(['user-log-row-103', 'user-log-row-102', 'user-log-row-101']);

    // Line one is the person, line two the role and the stored date text, unparsed.
    const first = within(screen.getByTestId('user-log-row-101'));
    expect(first.getByText('Test Person 01')).toBeTruthy();
    expect(first.getByText('Employee · Mon, Nov 23, 2026 9:01 AM')).toBeTruthy();
    // The pill says Update for an update and Delete for a delete, with a word and not colour alone.
    expect(first.getByText('Update')).toBeTruthy();
    expect(within(screen.getByTestId('user-log-row-102')).getByText('Delete')).toBeTruthy();
    expect(within(screen.getByTestId('user-log-row-103')).getByText('HOD · Mon, Nov 23, 2026 9:03 AM')).toBeTruthy();
    expect(listRequests(server)[0].query.cursor).toBeUndefined();
  });

  it('shows the date text exactly as the server stored it, even when it is not a date', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: [userLog(1, { at: '23/11/2026 ?? 9 oclock' })] });
    await open(server);
    expect(await screen.findByText('Employee · 23/11/2026 ?? 9 oclock')).toBeTruthy();
  });

  it('copes with empty columns: no pill without an action, and the email stands in for a missing name', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: [userLog(1, { action: null, user_name: null, role: null, at: null })] });
    await open(server);
    const row = within(await screen.findByTestId('user-log-row-101'));
    expect(row.getByText('person01@example.test')).toBeTruthy();
    expect(screen.queryByTestId('user-log-action-101')).toBeNull();
  });

  it('shows an action it does not know in grey, as written', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: [userLog(1, { action: 'Create' })] });
    await open(server);
    expect(within(await screen.findByTestId('user-log-row-101')).getByText('Create')).toBeTruthy();
  });

  it('waits 300 ms after the last key before it searches, then sends the text as q', async () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: seed(5) });
    await open(server);
    await screen.findByText('Test Person 05');
    const before = listRequests(server).length;

    const field = screen.getByLabelText('Search the user activity log');
    await fireEvent.changeText(field, 'T');
    await fireEvent.changeText(field, 'Te');
    await fireEvent.changeText(field, 'Test Person 02');
    // Nothing yet: the keys came faster than the wait.
    expect(listRequests(server)).toHaveLength(before);

    await waitFor(() => expect(listRequests(server).length).toBeGreaterThan(before));
    const searched = listRequests(server).slice(before);
    expect(searched).toHaveLength(1);
    expect(searched[0].query).toMatchObject({ q: 'Test Person 02' });
    expect(searched[0].query.cursor).toBeUndefined();
    expect(await screen.findByText('Test Person 02')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Test Person 05')).toBeNull());
  });

  it('finds a row by the action word too, and clears the search again', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: seed(4) });
    await open(server);
    await screen.findByText('Test Person 04');

    await fireEvent.changeText(screen.getByLabelText('Search the user activity log'), 'delete');
    await waitFor(() => expect(screen.queryByText('Test Person 03')).toBeNull());
    expect(screen.getByText('Test Person 04')).toBeTruthy();
    expect(screen.getByText('Test Person 02')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Search the user activity log'), '');
    expect(await screen.findByText('Test Person 03')).toBeTruthy();
  });

  it('loads the next page with the cursor the server gave, and stops on the last page', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: seed(30) });
    const app = await open(server);
    await screen.findByText('Test Person 30');
    expect(listRequests(server)).toHaveLength(1);
    expect(listRequests(server)[0].query).toMatchObject({ limit: '25' });

    await act(async () => {
      fireEvent(screen.getByTestId('user-log-list'), 'endReached');
    });
    await waitFor(() => expect(listRequests(server)).toHaveLength(2));
    // The cursor of the first page ends at its last row (id 106, person 06), so the second page is the five oldest rows.
    expect(listRequests(server)[1].query).toMatchObject({ cursor: 'after:106' });
    await waitFor(() => {
      const cached = app.client.getQueryCache().findAll({ queryKey: ['activity_log', 'list'] })[0];
      const pages = (cached.state.data as { pages: { data: { id: number }[] }[] }).pages;
      expect(pages.map((p) => p.data.length)).toEqual([25, 5]);
      expect(pages[1].data.map((row) => row.id)).toEqual([105, 104, 103, 102, 101]);
    });

    // The last page has no cursor: reaching the end again asks for nothing.
    await act(async () => {
      fireEvent(screen.getByTestId('user-log-list'), 'endReached');
    });
    expect(listRequests(server)).toHaveLength(2);
  });

  it('keeps the rows it has and offers to try again when the next page fails', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: seed(30) });
    await open(server);
    await screen.findByText('Test Person 30');
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /admin/activity-log' });

    await act(async () => {
      fireEvent(screen.getByTestId('user-log-list'), 'endReached');
    });
    expect(await screen.findByTestId('user-log-more-error')).toBeTruthy();
    expect(screen.getByText('Test Person 30')).toBeTruthy();

    await fireEvent.press(within(screen.getByTestId('user-log-more-error')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('user-log-more-error')).toBeNull());
  });

  it('starts again from the newest row when pulled', async () => {
    const server = createFakeServer();
    const state = installActivityLogRoutes(server, { users: [userLog(1)] });
    await open(server);
    await screen.findByText('Test Person 01');

    state.users.push(userLog(2));
    const refresh = screen.getByTestId('user-log-list').props.refreshControl;
    await act(async () => {
      await refresh.props.onRefresh();
    });
    await waitFor(() => expect(listRequests(server)).toHaveLength(2));
    expect(listRequests(server)[1].query.cursor).toBeUndefined();
    expect(await screen.findByText('Test Person 02')).toBeTruthy();
  });

  it('is read only: it sends nothing but GET requests', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: seed(3) });
    await open(server);
    await screen.findByText('Test Person 03');
    await fireEvent.changeText(screen.getByLabelText('Search the user activity log'), 'Test');
    await waitFor(() => expect(listRequests(server).length).toBeGreaterThan(1));
    expect(server.requests().filter((request) => request.path.startsWith('/admin') && request.method !== 'GET')).toEqual([]);
    expect(listRequests(server).every((request) => request.method === 'GET')).toBe(true);
  });

  describe('privacy', () => {
    it('blocks screenshots while it is on screen', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      await open(server);
      await screen.findByText('Test Person 01');
      expect(usePreventScreenCapture).toHaveBeenCalled();
    });

    it('keeps its answers off the disk', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      const app = await open(server);
      await screen.findByText('Test Person 01');
      const queries = app.client.getQueryCache().findAll({ queryKey: ['activity_log'] });
      expect(queries.length).toBeGreaterThan(0);
      for (const query of queries) expect(query.meta).toMatchObject({ persist: false });
    });
  });

  describe('who gets the list', () => {
    it('shows the no access state, and asks nothing, without activity_log.access', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      await open(server, { session: 'employee', caps: ['me.access'] });
      expect(await screen.findByTestId('user-log-forbidden')).toBeTruthy();
      expect(screen.queryByLabelText('Search the user activity log')).toBeNull();
      expect(screen.queryByText('Try again')).toBeNull();
      expect(listRequests(server)).toHaveLength(0);
    });

    it('shows the no access state when the server says 403', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-log', forbidden());
      await open(server);
      expect(await screen.findByTestId('user-log-forbidden')).toBeTruthy();
      expect(screen.queryByText('Try again')).toBeNull();
    });

    it('lets a Super Admin read the log (access without the trail key)', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      await open(server, { caps: ['activity_log.access'] });
      expect(await screen.findByText('Test Person 01')).toBeTruthy();
    });
  });

  describe('states', () => {
    it('shows a skeleton while the first page loads', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-log', () => new Promise(() => undefined));
      await open(server);
      expect(await screen.findByTestId('user-log-skeleton')).toBeTruthy();
    });

    it('says when the log is empty', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [] });
      await open(server);
      expect(await screen.findByText('No activity yet')).toBeTruthy();
    });

    it('says when a search matches nobody', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      await open(server);
      await screen.findByText('Test Person 01');
      await fireEvent.changeText(screen.getByLabelText('Search the user activity log'), 'zzz');
      expect(await screen.findByText('No one matches')).toBeTruthy();
    });

    it('shows the error with Try again, and loads once the server answers', async () => {
      const server = createFakeServer();
      const state = installActivityLogRoutes(server, { users: [userLog(1)] });
      server.get('/admin/activity-log', apiError('server_error', 'Something broke.', 500));
      await open(server);
      expect(await screen.findByText("Couldn't load the user activity log")).toBeTruthy();

      installActivityLogRoutes(server, { users: state.users });
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Test Person 01')).toBeTruthy();
    });

    it('shows an error for an answer that is not the contract, in plain words', async () => {
      const server = createFakeServer();
      server.get('/admin/activity-log', { surprise: true });
      await open(server);
      expect(await screen.findByText("Couldn't load the user activity log")).toBeTruthy();
      expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    });

    it('shows the offline banner while the phone has no connection and keeps the rows it has', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      const app = await open(server);
      await screen.findByText('Test Person 01');
      expect(screen.queryByTestId('offline-banner')).toBeNull();
      await app.setOnline(false);
      expect(await screen.findByTestId('offline-banner')).toBeTruthy();
      expect(screen.getByText('Test Person 01')).toBeTruthy();
    });

    it('says so, not an endless skeleton, when the phone is offline and nothing was saved', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      const app = await open(server);
      await screen.findByText('Test Person 01');

      await app.setOnline(false);
      // Nothing saved any more: the list query now waits for a connection.
      await act(async () => {
        await app.client.resetQueries({ queryKey: ['activity_log', 'list'] });
      });
      expect(await screen.findByTestId('user-log-offline-empty')).toBeTruthy();
      expect(screen.getByText("Couldn't load the user activity log")).toBeTruthy();
      expect(screen.queryByTestId('user-log-skeleton')).toBeNull();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();

      // Back online, the waiting query goes out by itself and the rows come back.
      await app.setOnline(true);
      expect(await screen.findByText('Test Person 01')).toBeTruthy();
      expect(screen.queryByTestId('user-log-offline-empty')).toBeNull();
    });
  });

  describe('Back', () => {
    it('goes back to the list of logs when the screen was the first of its stack', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { users: [userLog(1)] });
      const app = await open(server);
      await screen.findByText('Test Person 01');
      await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
      expect(app.router?.replace).toHaveBeenCalledWith('/m/activity_log');
    });
  });
});
