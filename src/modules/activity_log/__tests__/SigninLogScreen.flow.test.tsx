import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import { SigninLogScreen } from '../screens/SigninLogScreen';
import { ADMIN_CAPS, SUPER_ADMIN_CAPS, installActivityLogRoutes, signinLog } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

function listRequests(server: FakeServer) {
  return server.requests('GET /admin/signin-log');
}

function seed(count: number) {
  return Array.from({ length: count }, (_, i) => signinLog(i + 1));
}

async function open(server: FakeServer, options: { caps?: string[]; session?: 'admin' | 'employee' } = {}) {
  return renderWithApp(<SigninLogScreen />, { session: options.session ?? 'admin', caps: options.caps ?? ADMIN_CAPS, server });
}

describe('SigninLogScreen', () => {
  it('lists the sign-ins newest first: the person and staff ID, then what happened and the stored date text', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { signins: [signinLog(1), signinLog(2), signinLog(3)] });
    await open(server, { caps: SUPER_ADMIN_CAPS });

    expect(await screen.findByText('Test Person 03 (TP9003)')).toBeTruthy();
    const ids = screen.getAllByTestId(/^signin-log-row-/).map((node) => node.props.testID);
    expect(ids).toEqual(['signin-log-row-203', 'signin-log-row-202', 'signin-log-row-201']);

    const first = within(screen.getByTestId('signin-log-row-201'));
    expect(first.getByText('Test Person 01 (TP9001)')).toBeTruthy();
    expect(first.getByText('Has log in with PIN (app) · Tue, Nov 24, 2026 8:01 AM')).toBeTruthy();
    expect(within(screen.getByTestId('signin-log-row-202')).getByText('Has log out · Tue, Nov 24, 2026 8:02 AM')).toBeTruthy();
    // Only the user log has a pill.
    expect(screen.queryByTestId('pill')).toBeNull();
  });

  it('shows the date text as it comes and copes with empty columns', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, {
      signins: [signinLog(1, { at: 'yesterday-ish' }), signinLog(2, { name: null }), signinLog(3, { description: null, at: null })],
    });
    await open(server);
    expect(await screen.findByText('Has log in with PIN (app) · yesterday-ish')).toBeTruthy();
    expect(within(screen.getByTestId('signin-log-row-202')).getByText('TP9002')).toBeTruthy();
    expect(within(screen.getByTestId('signin-log-row-203')).getByText('Test Person 03 (TP9003)')).toBeTruthy();
  });

  it('searches by name or staff ID after 300 ms and sends the text as q', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { signins: seed(5) });
    await open(server);
    await screen.findByText('Test Person 05 (TP9005)');
    const before = listRequests(server).length;

    await fireEvent.changeText(screen.getByLabelText('Search the sign-in log'), 'TP9002');
    expect(listRequests(server)).toHaveLength(before);
    await waitFor(() => expect(listRequests(server).length).toBeGreaterThan(before));
    expect(listRequests(server).at(-1)?.query).toMatchObject({ q: 'TP9002' });
    expect(await screen.findByText('Test Person 02 (TP9002)')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Test Person 05 (TP9005)')).toBeNull());
  });

  it('pages with the cursor the server gave', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { signins: seed(30) });
    const app = await open(server);
    await screen.findByText('Test Person 30 (TP9030)');

    await act(async () => {
      fireEvent(screen.getByTestId('signin-log-list'), 'endReached');
    });
    await waitFor(() => expect(listRequests(server)).toHaveLength(2));
    expect(listRequests(server)[1].query).toMatchObject({ cursor: 'after:206' });
    await waitFor(() => {
      const cached = app.client.getQueryCache().findAll({ queryKey: ['activity_log', 'list'] })[0];
      const pages = (cached.state.data as { pages: { data: unknown[] }[] }).pages;
      expect(pages.map((p) => p.data.length)).toEqual([25, 5]);
    });
  });

  it('blocks screenshots and keeps its answers off the disk', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { signins: [signinLog(1)] });
    const app = await open(server);
    await screen.findByText('Test Person 01 (TP9001)');
    expect(usePreventScreenCapture).toHaveBeenCalled();
    for (const query of app.client.getQueryCache().findAll({ queryKey: ['activity_log'] })) {
      expect(query.meta).toMatchObject({ persist: false });
    }
  });

  it('keeps the two logs apart: the sign-in log never reads the user log', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { signins: [signinLog(1)] });
    await open(server);
    await screen.findByText('Test Person 01 (TP9001)');
    expect(server.requests('GET /admin/activity-log')).toHaveLength(0);
  });

  describe('who gets the list', () => {
    it('shows the no access state, and asks nothing, without activity_log.access', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { signins: [signinLog(1)] });
      await open(server, { session: 'employee', caps: ['me.access'] });
      expect(await screen.findByTestId('signin-log-forbidden')).toBeTruthy();
      expect(screen.queryByLabelText('Search the sign-in log')).toBeNull();
      expect(listRequests(server)).toHaveLength(0);
    });

    it('shows the no access state when the server says 403', async () => {
      const server = createFakeServer();
      server.get('/admin/signin-log', forbidden());
      await open(server);
      expect(await screen.findByTestId('signin-log-forbidden')).toBeTruthy();
      expect(screen.queryByText('Try again')).toBeNull();
    });
  });

  describe('states', () => {
    it('shows a skeleton while the first page loads', async () => {
      const server = createFakeServer();
      server.get('/admin/signin-log', () => new Promise(() => undefined));
      await open(server);
      expect(await screen.findByTestId('signin-log-skeleton')).toBeTruthy();
    });

    it('says when there are no sign-ins', async () => {
      const empty = createFakeServer();
      installActivityLogRoutes(empty, { signins: [] });
      await open(empty);
      expect(await screen.findByText('No sign-ins yet')).toBeTruthy();
    });

    it('says when a search matches nobody', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { signins: [signinLog(1)] });
      await open(server);
      await screen.findByText('Test Person 01 (TP9001)');
      await fireEvent.changeText(screen.getByLabelText('Search the sign-in log'), 'zzz');
      expect(await screen.findByText('No one matches')).toBeTruthy();
    });

    it('shows the error with Try again, and loads once the server answers', async () => {
      const server = createFakeServer();
      const state = installActivityLogRoutes(server, { signins: [signinLog(1)] });
      server.get('/admin/signin-log', apiError('server_error', 'Something broke.', 500));
      await open(server);
      expect(await screen.findByText("Couldn't load the sign-in log")).toBeTruthy();

      installActivityLogRoutes(server, { signins: state.signins });
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Test Person 01 (TP9001)')).toBeTruthy();
    });

    it('shows the offline banner and keeps the rows it has', async () => {
      const server = createFakeServer();
      installActivityLogRoutes(server, { signins: [signinLog(1)] });
      const app = await open(server);
      await screen.findByText('Test Person 01 (TP9001)');
      await app.setOnline(false);
      expect(await screen.findByTestId('offline-banner')).toBeTruthy();
      expect(screen.getByText('Test Person 01 (TP9001)')).toBeTruthy();
    });
  });
});
