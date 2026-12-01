import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import { BirthdaysScreen } from '../screens/BirthdaysScreen';
import { HOD_CAPS, birthday, installHodRoutes, person } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

async function open(server: FakeServer, caps: string[] = HOD_CAPS) {
  return renderWithApp(<BirthdaysScreen />, { session: 'hod', caps, server });
}

describe('BirthdaysScreen', () => {
  it('shows a row for each birthday: photo, name, position, "turns 31" and the date with the days left, soonest first', async () => {
    const server = createFakeServer();
    installHodRoutes(
      server,
      [person(1), person(2), person(3)],
      [
        birthday(3, { in_days: 20, day: 1, month: 1, turning_age: 45, position: 'Test Porter' }),
        birthday(1, { in_days: 5, day: 12, month: 12, turning_age: 31 }),
        birthday(2, { in_days: 0, day: 7, month: 12, turning_age: null }),
      ],
    );
    await open(server);

    const list = await screen.findByTestId('birthdays-list');
    const rows = within(list).getAllByTestId(/^birthday-row-/);
    // Soonest first, whatever order the server used.
    expect(rows.map((row) => row.props.testID)).toEqual(['birthday-row-502', 'birthday-row-501', 'birthday-row-503']);

    const one = within(screen.getByTestId('birthday-row-501'));
    expect(one.getByText('Test Person 01')).toBeTruthy();
    expect(one.getByText(/Test Cook · turns 31/)).toBeTruthy();
    expect(one.getByText(/12 December · in 5 days/)).toBeTruthy();

    expect(within(screen.getByTestId('birthday-row-503')).getByText(/Test Porter · turns 45/)).toBeTruthy();
    expect(within(screen.getByTestId('birthday-row-503')).getByText(/1 January · in 20 days/)).toBeTruthy();
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('leaves out "turns" when the server could not read the year, and says "today"', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(2)], [birthday(2, { in_days: 0, day: 7, month: 12, turning_age: null })]);
    await open(server);
    const row = within(await screen.findByTestId('birthday-row-502'));
    expect(row.getByText(/Test Clerk/)).toBeTruthy();
    expect(row.queryByText(/turns/)).toBeNull();
    expect(row.getByText(/7 December · today/)).toBeTruthy();
  });

  it('has an accessible label that reads the whole row', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], [birthday(1)]);
    await open(server);
    expect(await screen.findByRole('button', { name: 'Test Person 01, Test Cook · turns 31, 12 December · in 5 days' })).toBeTruthy();
  });

  it('opens the person when a row is pressed', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], [birthday(1)]);
    const app = await open(server);
    await fireEvent.press(await screen.findByTestId('birthday-row-501'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/hod/501');
  });

  it('says "No birthdays this month or next" when there are none', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], []);
    await open(server);
    expect(await screen.findByText('No birthdays this month or next')).toBeTruthy();
    expect(screen.queryByTestId('birthdays-list')).toBeNull();
  });

  it('shows a skeleton while it loads', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    server.get('/hod/employees/birthdays', () => new Promise(() => undefined));
    await open(server);
    expect(await screen.findByTestId('birthdays-skeleton')).toBeTruthy();
  });

  it('shows the error with Try again, and the birthdays once the server answers', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], [birthday(1)]);
    server.get('/hod/employees/birthdays', apiError('server_error', 'Broken.', 500));
    await open(server);
    expect(await screen.findByText("Couldn't load birthdays")).toBeTruthy();

    installHodRoutes(server, [person(1)], [birthday(1)]);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
  });

  it('shows the no access state for a person without employee.hod, and asks the server for nothing', async () => {
    const denied = createFakeServer();
    installHodRoutes(denied, [], [birthday(1)]);
    await open(denied, ['employee.access']);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(denied.requests('GET /hod/employees/birthdays')).toHaveLength(0);
  });

  it('shows the no access state when the server says 403', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    server.get('/hod/employees/birthdays', forbidden());
    await open(server);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
  });

  it('refreshes when pulled and shows the offline banner without a connection', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)], [birthday(1)]);
    const app = await open(server);
    await screen.findByText('Test Person 01');
    const before = server.requests('GET /hod/employees/birthdays').length;

    await act(async () => {
      await screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(server.requests('GET /hod/employees/birthdays').length).toBeGreaterThan(before));

    await app.setOnline(false);
    expect(await screen.findByTestId('offline-banner')).toBeTruthy();
    expect(screen.getByText('Test Person 01')).toBeTruthy();
  });
});
