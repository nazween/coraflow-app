import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import { SEARCH_DEBOUNCE_MS, HodListScreen } from '../screens/HodListScreen';
import { HOD_CAPS, birthday, installHodRoutes, person } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

function listRequests(server: FakeServer) {
  return server.requests('GET /hod/employees');
}

function seed(count: number) {
  return Array.from({ length: count }, (_, i) => person(i + 1));
}

async function open(server: FakeServer, caps: string[] = HOD_CAPS) {
  return renderWithApp(<HodListScreen />, { session: 'hod', caps, server });
}

describe('HodListScreen', () => {
  it('lists the Active people of the department with their work line and a Verified or Unverified pill', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1), person(2), person(3), person(4, { status: 'Inactive' })]);
    await open(server);

    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    expect(within(screen.getByTestId('employee-row-501')).getByText('Test Cook · Test Kitchen')).toBeTruthy();
    expect(within(screen.getByTestId('employee-row-503')).getByText('Unverified')).toBeTruthy();
    expect(within(screen.getByTestId('employee-row-501')).getByText('Verified')).toBeTruthy();
    // The Inactive person is not in the head's list, and the count says how many are.
    expect(screen.queryByText('Test Person 04')).toBeNull();
    expect(await screen.findByText('3 active people')).toBeTruthy();
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('asks only the head-of-department route, with no status, department or role', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    await open(server);
    await screen.findByText('Test Person 01');

    expect(listRequests(server)).toHaveLength(1);
    expect(listRequests(server)[0].query).toEqual({ limit: '25' });
    expect(server.requests('GET /hr/employees')).toHaveLength(0);
    expect(server.requests('GET /hr/employees/options')).toHaveLength(0);
  });

  it('says "1 active person" for one', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    await open(server);
    expect(await screen.findByText('1 active person')).toBeTruthy();
  });

  it('waits 300 ms after the last key before it searches, and sends the text as q', async () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    const server = createFakeServer();
    installHodRoutes(server, [person(1), person(2)]);
    await open(server);
    await screen.findByText('Test Person 01');
    const before = listRequests(server).length;

    const field = screen.getByLabelText('Search employees');
    await fireEvent.changeText(field, 'T');
    await fireEvent.changeText(field, 'Te');
    await fireEvent.changeText(field, 'Test Person 02');
    // Nothing yet: the keys came faster than the wait.
    expect(listRequests(server)).toHaveLength(before);

    await waitFor(() => expect(listRequests(server).length).toBeGreaterThan(before));
    const searched = listRequests(server).slice(before);
    expect(searched).toHaveLength(1);
    expect(searched[0].query).toMatchObject({ q: 'Test Person 02' });
    expect(await screen.findByText('Test Person 02')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Test Person 01')).toBeNull());
  });

  it('says when nobody matches the search', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    await open(server);
    await screen.findByText('Test Person 01');
    await fireEvent.changeText(screen.getByLabelText('Search employees'), 'zzz');
    expect(await screen.findByText('No one matches')).toBeTruthy();
  });

  it('loads the next page when the list reaches its end, with the cursor the server gave', async () => {
    const server = createFakeServer();
    installHodRoutes(server, seed(30));
    const app = await open(server);
    await screen.findByText('Test Person 01');
    expect(listRequests(server)).toHaveLength(1);
    expect(listRequests(server)[0].query.cursor).toBeUndefined();

    await act(async () => {
      fireEvent(screen.getByTestId('hod-list'), 'endReached');
    });
    await waitFor(() => expect(listRequests(server)).toHaveLength(2));
    expect(listRequests(server)[1].query).toMatchObject({ cursor: '25' });
    await waitFor(() => {
      const cached = app.client.getQueryCache().findAll({ queryKey: ['employee', 'hod', 'list'] })[0];
      const pages = (cached.state.data as { pages: { data: unknown[] }[] }).pages;
      expect(pages.map((p) => p.data.length)).toEqual([25, 5]);
    });

    // The last page has no cursor: reaching the end again asks for nothing.
    await act(async () => {
      fireEvent(screen.getByTestId('hod-list'), 'endReached');
    });
    expect(listRequests(server)).toHaveLength(2);
  });

  it('refreshes when pulled', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    await open(server);
    await screen.findByText('Test Person 01');

    const refresh = screen.getByTestId('hod-list').props.refreshControl;
    await act(async () => {
      await refresh.props.onRefresh();
    });
    await waitFor(() => expect(listRequests(server)).toHaveLength(2));
  });

  it('refreshes the Birthdays card too when the list is pulled', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], [birthday(1)]);
    await open(server);
    await screen.findByTestId('employee-row-501');
    await within(await screen.findByTestId('hod-birthdays-card')).findByTestId('birthday-row-501');
    const before = server.requests('GET /hod/employees/birthdays').length;

    await act(async () => {
      await screen.getByTestId('hod-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(server.requests('GET /hod/employees/birthdays').length).toBeGreaterThan(before));
  });

  it('opens a person and the add form', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    const app = await open(server);
    await fireEvent.press(await screen.findByTestId('employee-row-501'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/hod/501');

    await fireEvent.press(screen.getByRole('button', { name: 'New employee' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/hod/new');
  });
});

describe('the Birthdays card', () => {
  it('shows the next three birthdays with photo, name and date, and opens the birthdays screen', async () => {
    const server = createFakeServer();
    installHodRoutes(
      server,
      seed(5),
      [
        birthday(1, { in_days: 0, day: 23, month: 11 }),
        birthday(2, { in_days: 1, day: 24, month: 11 }),
        birthday(3, { in_days: 5, day: 12, month: 12 }),
        birthday(4, { in_days: 9, day: 16, month: 12 }),
        birthday(5, { in_days: 12, day: 19, month: 12 }),
      ],
    );
    const app = await open(server);
    const card = await screen.findByTestId('hod-birthdays-card');
    await within(card).findByText('Test Person 01');

    expect(within(card).getByText('23 November · today')).toBeTruthy();
    expect(within(card).getByText('24 November · tomorrow')).toBeTruthy();
    expect(within(card).getByText('12 December · in 5 days')).toBeTruthy();
    // Only three of the five.
    expect(within(card).getByTestId('birthday-row-503')).toBeTruthy();
    expect(within(card).queryByTestId('birthday-row-504')).toBeNull();
    expect(within(card).queryByText('Test Person 05')).toBeNull();
    // The age is for the screen; the card has the date only.
    expect(within(card).queryByText(/turns/)).toBeNull();

    await fireEvent.press(within(card).getByRole('button', { name: 'Birthdays' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/hod/birthdays');
    await fireEvent.press(within(card).getByTestId('birthday-row-502'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/employee/hod/birthdays');
    // A person's row opens the birthdays screen, not the person, and a screen reader is told so.
    expect(within(card).getByRole('button', { name: /^Test Person 02/ }).props.accessibilityHint).toBe('Opens all upcoming birthdays');
    expect(server.requests('GET /hod/employees/birthdays')).toHaveLength(1);
  });

  it('says so when no birthday is coming up, and still opens the screen', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], []);
    const app = await open(server);
    expect(await within(await screen.findByTestId('hod-birthdays-card')).findByText('No birthdays this month or next')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('hod-birthdays-open'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/hod/birthdays');
  });

  it('does not hold up the list when the birthdays fail', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    server.get('/hod/employees/birthdays', apiError('server_error', 'Broken.', 500));
    await open(server);
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    expect(await within(screen.getByTestId('hod-birthdays-card')).findByText("Couldn't load birthdays", {}, { timeout: 8000 })).toBeTruthy();
  }, 15_000);

  it('goes away while a search is typed, so the results start at the top', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1), person(2)], [birthday(1)]);
    await open(server);
    await screen.findByTestId('hod-birthdays-card');
    await fireEvent.changeText(screen.getByLabelText('Search employees'), 'Person 02');
    await waitFor(() => expect(screen.queryByTestId('hod-birthdays-card')).toBeNull());
    await fireEvent.changeText(screen.getByLabelText('Search employees'), '');
    expect(await screen.findByTestId('hod-birthdays-card')).toBeTruthy();
  });
});

describe('who gets the list, and its states', () => {
  it('shows the no access state to a person without employee.hod, and asks the server for nothing', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], [birthday(1)]);
    await open(server, ['employee.access']);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(listRequests(server)).toHaveLength(0);
    expect(server.requests('GET /hod/employees/birthdays')).toHaveLength(0);
    expect(screen.queryByTestId('hod-list')).toBeNull();
  });

  it('shows the no access state when the server says 403', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    server.get('/hod/employees', forbidden());
    await open(server);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
    // No "New employee" button over a screen the account may not use.
    expect(screen.queryByTestId('hod-add')).toBeNull();
  });

  it('shows a skeleton while the first page loads', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    server.get('/hod/employees', () => new Promise(() => undefined));
    await open(server);
    expect(await screen.findByTestId('hod-list-skeleton')).toBeTruthy();
  });

  it('says when the department has nobody yet', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    await open(server);
    expect(await screen.findByText('No employees yet')).toBeTruthy();
  });

  it('shows the error with Try again, and loads once the server answers', async () => {
    const server = createFakeServer();
    const state = installHodRoutes(server, [person(1)]);
    server.get('/hod/employees', apiError('server_error', 'Something broke.', 500));
    await open(server);
    expect(await screen.findByText("Couldn't load employees")).toBeTruthy();

    installHodRoutes(server, state.people);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
  });

  it('shows the offline banner while the phone has no connection and keeps the rows it has', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    const app = await open(server);
    await screen.findByText('Test Person 01');
    expect(screen.queryByTestId('offline-banner')).toBeNull();
    await app.setOnline(false);
    expect(await screen.findByTestId('offline-banner')).toBeTruthy();
    expect(screen.getByText('Test Person 01')).toBeTruthy();
  });
});
