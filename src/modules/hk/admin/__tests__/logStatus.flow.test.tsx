/**
 * /m/hk/admin/log-status (acceptance 5 and 7): who has logged their rooms for one date and service, with the cut-off and whether it is
 * final; opened with the date and the service of a link (the push deep link is walked through the real routes in route.test.tsx).
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { LogStatusScreen } from '../screens/LogStatusScreen';
import { DAY, logStatusJson } from '../testing/fixtures';
import { openAdmin, quietNativeBits } from '../testing/open';

configure({ asyncUtilTimeout: 6000 });

const READ = 'GET /housekeeping/admin/log-status';

beforeEach(() => {
  resetNetMonitor();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('<LogStatusScreen />', () => {
  it('asks for the service day and the service whose cut-off has not passed', async () => {
    const { server } = await openAdmin(<LogStatusScreen />);
    await screen.findByTestId('hk-admin-log-sentence');
    expect(server.requests(READ)[0].query).toEqual({});
    expect(screen.getByText('Closes at 17:00. Live: rooms are shown as they are now.')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-log-room-105')).getByText('Never logged')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-log-room-106')).getByText('Closed automatically')).toBeTruthy();
  });

  it('opens on the date and the service of its link, and says when it is final', async () => {
    const { server } = await openAdmin(<LogStatusScreen date={DAY} slot="evening" />);
    expect(await screen.findByText('Closed at 22:00: this is the final summary.')).toBeTruthy();
    expect(server.requests(READ)[0].query).toEqual({ date: DAY, slot: 'evening' });
    expect(screen.getByRole('radio', { name: 'Evening' })).toBeChecked();
  });

  it('ignores a date or a service that cannot be one', async () => {
    const { server } = await openAdmin(<LogStatusScreen date="tomorrow" slot="lunch" />, { settle: false });
    await screen.findByTestId('hk-admin-log-sentence');
    expect(server.requests(READ)[0].query).toEqual({});
  });

  it('lists who is behind first, with the rooms still to log, and a room opens its visit', async () => {
    const { app } = await openAdmin(<LogStatusScreen />);
    const first = await screen.findByTestId('hk-admin-log-attendant-0');
    expect(within(first).getByText('Test Board Attendant')).toBeTruthy();
    expect(within(first).getByText(/Not a portal user/)).toBeTruthy();
    expect(within(first).getByText('0 of 2 logged')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-log-attendant-1')).getByText('Test Attendant Two')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-log-attendant-2')).getByText('Test Attendant One')).toBeTruthy();
    expect(screen.getAllByTestId(/^hk-admin-log-attendant-\d+$/)).toHaveLength(3);

    // Only the rooms that are not logged are listed; one with a visit opens it.
    expect(screen.getByTestId('hk-admin-log-room-105')).toBeTruthy();
    expect(screen.getByTestId('hk-admin-log-room-106')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-log-room-102')).toBeNull();
    await fireEvent.press(screen.getByTestId('hk-admin-log-room-103'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/hk/admin/visit/505');
    // A room that was never started has no visit to open.
    await fireEvent.press(screen.getByTestId('hk-admin-log-room-105'));
    expect(app.router?.push).toHaveBeenCalledTimes(1);
  });

  it('keeps the attendants who logged every room apart', async () => {
    await openAdmin(<LogStatusScreen />);
    const done = await screen.findByTestId('hk-admin-log-complete');
    expect(within(done).getByText('Test Attendant Four')).toBeTruthy();
    expect(within(done).getByText('2 of 2 logged')).toBeTruthy();
    expect(within(done).queryByText('Test Attendant Two')).toBeNull();
  });

  it('says every room is logged when nobody is behind', async () => {
    const all = [{ room_no: '101', state: 'logged', visit_id: 501 }];
    await openAdmin(<LogStatusScreen />, {
      customize: (server) =>
        server.get(
          '/housekeeping/admin/log-status',
          logStatusJson({
            status: {
              counts: { logged: 1, open: 0, never: 0, auto: 0, total: 1 },
              attendants: [{ id: 21, staff_id: 'TEST0021', name: 'Test Attendant One', rooms: all, logged: 1, total: 1 }],
            },
          }),
        ),
    });
    expect(await screen.findByTestId('hk-admin-log-done')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-log-attendant-0')).toBeNull();
  });

  it('says when the room list of the day is not available', async () => {
    await openAdmin(<LogStatusScreen />, { customize: (server) => server.get('/housekeeping/admin/log-status', logStatusJson({ status: null })) });
    expect(await screen.findByText('The room list for this day is not available.')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-log-counts')).toBeNull();
  });

  it('switches the service, steps the day, and goes back to now', async () => {
    const { server } = await openAdmin(<LogStatusScreen />);
    await screen.findByTestId('hk-admin-log-sentence');
    expect(screen.queryByTestId('hk-admin-log-date-reset')).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    await waitFor(() => expect(server.requests(READ).at(-1)?.query).toEqual({ slot: 'evening' }));
    expect(await screen.findByText('Closed at 22:00: this is the final summary.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('hk-admin-log-date-next'));
    await waitFor(() => expect(server.requests(READ).at(-1)?.query).toEqual({ date: '2026-11-25', slot: 'evening' }));

    await fireEvent.press(await screen.findByTestId('hk-admin-log-date-reset'));
    await waitFor(() => expect(server.requests(READ).at(-1)?.query).toEqual({}));
  });

  it('shows the forbidden state without hk.admin', async () => {
    const { server } = await openAdmin(<LogStatusScreen date={DAY} slot="morning" />, { caps: ['hk.access', 'hk.menu', 'hk.attendant'], settle: false });
    expect(screen.getByTestId('hk-admin-forbidden')).toBeTruthy();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});
