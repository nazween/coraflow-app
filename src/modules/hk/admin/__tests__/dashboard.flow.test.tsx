/**
 * /m/hk/admin (acceptance 1 and 7): the dashboard asks for the service day, shows the four count widgets from the summary, the rollover
 * banner only when the server sends one, the visits by room with the status of both services (a row opens the editor), the links to the
 * other admin screens, and every state: an empty day, a failed read with "Try again", offline, and forbidden without hk.admin.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok } from '@/testing';

import { DashboardScreen } from '../screens/DashboardScreen';
import { dashboardJson, rolloverNotice } from '../testing/fixtures';
import { openAdmin, quietNativeBits } from '../testing/open';

configure({ asyncUtilTimeout: 6000 });

const READ = 'GET /housekeeping/admin/dashboard';

beforeEach(() => {
  resetNetMonitor();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

const widget = (key: string) => screen.getByTestId(`hk-admin-widget-${key}`).props.accessibilityLabel as string;

describe('<DashboardScreen />', () => {
  it('asks for the service day (no date) and shows the four counts from the summary', async () => {
    const { server } = await openAdmin(<DashboardScreen />);
    expect(server.requests(READ)[0].query).toEqual({});
    expect(widget('done')).toBe('Done: 3, of 6 visits. Opens Rooms.');
    expect(widget('in_progress')).toBe('In progress: 2, started, not finished. Opens Rooms.');
    expect(widget('not_serviced')).toBe('Not serviced: 2, DND, lock or refused. Opens Rooms.');
    expect(widget('total')).toBe('Total: 6, visits on this day. Opens Rooms.');
  });

  it('opens on the day its link names', async () => {
    const { server } = await openAdmin(<DashboardScreen date="2026-11-20" />);
    expect(server.requests(READ)[0].query).toEqual({ date: '2026-11-20' });
  });

  it('shows no rollover banner while the TV board is on the day', async () => {
    await openAdmin(<DashboardScreen />);
    await screen.findByTestId('hk-admin-room-101-morning');
    expect(screen.queryByTestId('hk-admin-rollover')).toBeNull();
  });

  it('shows the rollover banner when the server sends one', async () => {
    await openAdmin(<DashboardScreen />, { customize: (server) => server.get('/housekeeping/admin/dashboard', ok(dashboardJson({ rollover_notice: rolloverNotice() }))) });
    const banner = await screen.findByTestId('hk-admin-rollover');
    expect(within(banner).getByText('Day rollover is overdue')).toBeTruthy();
    expect(within(banner).getByText(/The TV board still shows Monday 23 November, so this morning's services are not on it/)).toBeTruthy();
    expect(within(banner).getByText(/Last rollover: Sunday 22 November 22:41 by Test Admin One/)).toBeTruthy();
  });

  it('lists the visits by room with the status of the morning and the evening service', async () => {
    await openAdmin(<DashboardScreen />);
    expect(await screen.findByTestId('hk-admin-room-101-morning')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-101-morning')).getByText('Done')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-101-evening')).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-102-evening')).getByText('Do not disturb')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-104-morning')).getByText('Refused')).toBeTruthy();
    // A service nobody started is "To do", and it cannot be opened: there is no visit to edit.
    expect(within(screen.getByTestId('hk-admin-room-104-evening')).getByText('To do')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-101')).getByText('Occupied · 2 guests')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-101-morning')).getByText(/Test Attendant One · 09:05 to 09:40 · bath towel x2, Beddings changed/)).toBeTruthy();
    expect(screen.getAllByTestId(/^hk-admin-room-\d+$/)).toHaveLength(4);
  });

  it('a row opens the visit editor; a service with no visit does not', async () => {
    const { app } = await openAdmin(<DashboardScreen />);
    await screen.findByTestId('hk-admin-room-101-morning');
    await fireEvent.press(screen.getByTestId('hk-admin-room-101-morning'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/hk/admin/visit/501');
    await fireEvent.press(screen.getByTestId('hk-admin-room-104-evening'));
    expect(app.router?.push).toHaveBeenCalledTimes(1);
  });

  it('links to Rooms, Attendants, Minibar, Log status and Reports', async () => {
    const { app } = await openAdmin(<DashboardScreen />);
    await screen.findByTestId('hk-admin-link-rooms');
    const links: readonly [string, string][] = [
      ['rooms', '/m/hk/admin/rooms'],
      ['attendants', '/m/hk/admin/attendants'],
      ['minibar', '/m/hk/minibar'],
      ['log-status', '/m/hk/admin/log-status'],
      ['reports', '/m/hk/admin/reports'],
    ];
    for (const [key, route] of links) {
      await fireEvent.press(screen.getByTestId(`hk-admin-link-${key}`));
      expect(app.router?.push).toHaveBeenLastCalledWith(route);
    }
    expect(app.router?.push).toHaveBeenCalledTimes(links.length);
  });

  it('a count card opens the rooms board with that status', async () => {
    const { app } = await openAdmin(<DashboardScreen />);
    await screen.findByTestId('hk-admin-widget-done');
    await fireEvent.press(screen.getByTestId('hk-admin-widget-not_serviced'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/hk/admin/rooms?status=not_serviced');
    await fireEvent.press(screen.getByTestId('hk-admin-widget-total'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/hk/admin/rooms');
  });

  it('on another day the count cards are numbers only: the rooms board is always the service day', async () => {
    const { app, server } = await openAdmin(<DashboardScreen />);
    await screen.findByTestId('hk-admin-room-101-morning');
    await fireEvent.press(screen.getByTestId('hk-admin-date-next'));
    await waitFor(() => expect(server.requests(READ).at(-1)?.query).toEqual({ date: '2026-11-25' }));
    await screen.findByText('No visits on this day');
    expect(widget('done')).toBe('Done: 0, no service done yet.');
    await fireEvent.press(screen.getByTestId('hk-admin-widget-done'));
    expect(app.router?.push).not.toHaveBeenCalled();

    // Back on the service day (picked by the stepper), the cards open the board again.
    await fireEvent.press(screen.getByTestId('hk-admin-date-prev'));
    await screen.findByTestId('hk-admin-room-101-morning');
    expect(widget('done')).toBe('Done: 3, of 6 visits. Opens Rooms.');
    await fireEvent.press(screen.getByTestId('hk-admin-widget-done'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/hk/admin/rooms?status=done');
  });

  it('steps one day at a time and goes back to the service day', async () => {
    const { server } = await openAdmin(<DashboardScreen />);
    await screen.findByTestId('hk-admin-room-101-morning');
    expect(screen.queryByTestId('hk-admin-date-reset')).toBeNull();

    await fireEvent.press(screen.getByTestId('hk-admin-date-next'));
    await waitFor(() => expect(server.requests(READ).at(-1)?.query).toEqual({ date: '2026-11-25' }));
    expect(await screen.findByText('No visits on this day')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('hk-admin-date-prev'));
    await fireEvent.press(await screen.findByTestId('hk-admin-date-prev'));
    await waitFor(() => expect(server.requests(READ).at(-1)?.query).toEqual({ date: '2026-11-23' }));

    await fireEvent.press(await screen.findByTestId('hk-admin-date-reset'));
    await waitFor(() => expect(server.requests(READ).at(-1)?.query).toEqual({}));
    expect(await screen.findByTestId('hk-admin-room-101-morning')).toBeTruthy();
  });

  it('a failed read offers Try again and reads again', async () => {
    // A 500 is not retried by the app, so the failure shows at once; a busy server would be tried again first.
    const { server } = await openAdmin(<DashboardScreen />, { customize: (board) => board.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: READ }) });
    const error = await screen.findByTestId('hk-admin-dashboard-error');
    expect(within(error).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(widget('done')).toBe('Done: couldn\'t load. Tap to try again.');
    // The links do not depend on the answer.
    expect(screen.getByTestId('hk-admin-link-rooms')).toBeTruthy();

    await fireEvent.press(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('hk-admin-room-101-morning')).toBeTruthy();
    expect(server.requests(READ).length).toBeGreaterThanOrEqual(2);
  });

  it('offline: what was read stays with the banner, a day never read says so, and it reads when back online', async () => {
    const { app, server } = await openAdmin(<DashboardScreen />);
    await screen.findByTestId('hk-admin-room-101-morning');

    await app.setOnline(false);
    expect(await screen.findByTestId('hk-admin-dashboard-offline')).toBeTruthy();
    expect(screen.getByTestId('hk-admin-room-101-morning')).toBeTruthy();

    // A day that was never read has nothing to show, and nothing is asked for it.
    await fireEvent.press(screen.getByTestId('hk-admin-date-next'));
    expect(await screen.findByTestId('hk-admin-dashboard-offline-empty')).toBeTruthy();
    expect(server.requests(READ).filter((request) => request.query.date === '2026-11-25')).toHaveLength(0);

    await app.setOnline(true);
    expect(await screen.findByText('No visits on this day')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-dashboard-offline-empty')).toBeNull();
    expect(server.requests(READ).filter((request) => request.query.date === '2026-11-25')).toHaveLength(1);
  });

  it('shows the forbidden state without hk.admin, and asks the portal for nothing', async () => {
    // A room attendant: every housekeeping right except the admin's.
    const { server } = await openAdmin(<DashboardScreen />, { caps: ['hk.access', 'hk.menu', 'hk.attendant', 'hk.room_service'] });
    expect(screen.getByTestId('hk-admin-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-widget-done')).toBeNull();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses an admin', async () => {
    await openAdmin(<DashboardScreen />, { customize: (board) => board.get('/housekeeping/admin/dashboard', forbidden()) });
    expect(await screen.findByTestId('hk-admin-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
