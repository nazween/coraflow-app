/**
 * The admin routes through the real app: the route files under src/app/m/hk/admin, the boot gate and the navigator, with the module's own
 * manifest. `/m/hk` sends an admin on to the dashboard (acceptance 1); the push deep link `/m/hk/admin/log-status?date=&slot=` opens Log
 * status with both (acceptance 5); and a person without hk.admin sees the forbidden state on any admin path they reach (acceptance 7).
 */
import { act, configure, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../../module';
import { installAdminRoutes } from '../testing/portal';
import { ADMIN_CAPS } from '../testing/open';

configure({ asyncUtilTimeout: 6000 });

/** The board is kept off the disk here: a delayed write of one test's cache must not reach the next test. */
const manifests = () => [{ ...manifest, persist: false }];

async function start(caps: readonly string[] = ADMIN_CAPS) {
  const server = createFakeServer();
  installAdminRoutes(server);
  const app: RoutedHarness = await renderApp({ session: 'admin', caps, server, manifests: manifests() });
  await screen.findByTestId('tabs-layout');
  return { app, server };
}

async function go(href: string): Promise<void> {
  await act(async () => {
    router.push(href as never);
  });
}

describe('the admin routes', () => {
  it('/m/hk lands an admin on the dashboard', async () => {
    const { app, server } = await start();
    await go('/m/hk');
    await waitFor(() => expect(app.pathname()).toBe('/m/hk/admin'));
    expect(await screen.findByTestId('hk-admin-room-101-morning')).toBeTruthy();
    expect(server.requests('GET /housekeeping/admin/dashboard')[0].query).toEqual({});
  });

  it('/m/hk/admin?date= opens the dashboard of that day', async () => {
    const { app, server } = await start();
    await go('/m/hk/admin?date=2026-11-20');
    expect(app.pathname()).toBe('/m/hk/admin');
    await waitFor(() => expect(server.requests('GET /housekeeping/admin/dashboard').at(-1)?.query).toEqual({ date: '2026-11-20' }));
  });

  it('/m/hk/admin/rooms opens the board, with the status filter of its link', async () => {
    const { app } = await start();
    await go('/m/hk/admin/rooms?status=done');
    expect(app.pathname()).toBe('/m/hk/admin/rooms');
    await screen.findByTestId('hk-admin-room-card-101-head');
    expect(screen.getByRole('radio', { name: 'Done, 2' })).toBeChecked();
    expect(screen.queryByTestId('hk-admin-room-card-103')).toBeNull();
  });

  it('/m/hk/admin/visit/[id] opens the editor of that visit', async () => {
    const { app, server } = await start();
    await go('/m/hk/admin/visit/501');
    expect(app.pathname()).toBe('/m/hk/admin/visit/501');
    expect(await screen.findByLabelText('Pax')).toBeTruthy();
    expect(server.requests('GET /housekeeping/admin/visits/501')).toHaveLength(1);
  });

  it('/m/hk/admin/attendants, /reports and /minibar-reports each read their own route', async () => {
    const { app, server } = await start();
    await go('/m/hk/admin/attendants');
    await screen.findByText('Rollover reminder by WhatsApp');
    expect(server.requests('GET /housekeeping/admin/attendants')).toHaveLength(1);

    await go('/m/hk/admin/reports');
    expect(await screen.findByText('Reports are now in Housekeeping Command')).toBeTruthy();
    expect(server.requests('GET /housekeeping/admin/reports')).toHaveLength(1);

    await go('/m/hk/admin/minibar-reports');
    expect(await screen.findByText('Minibar report')).toBeTruthy();
    expect(server.requests('GET /housekeeping/admin/minibar/reports')).toHaveLength(1);
    expect(app.pathname()).toBe('/m/hk/admin/minibar-reports');
  });

  it('the log status deep link opens the day and the service it names (a log notice push)', async () => {
    const { app, server } = await start();
    await go('/m/hk/admin/log-status?date=2026-11-24&slot=morning');
    expect(app.pathname()).toBe('/m/hk/admin/log-status');
    expect(await screen.findByText('Closes at 17:00. Live: rooms are shown as they are now.')).toBeTruthy();
    expect(server.requests('GET /housekeeping/admin/log-status')[0].query).toEqual({ date: '2026-11-24', slot: 'morning' });
    expect(app.segments()).toContain('log-status');
  });

  it('the log status deep link for the evening says the figures are final', async () => {
    const { server } = await start();
    await go('/m/hk/admin/log-status?date=2026-11-24&slot=evening');
    expect(await screen.findByText('Closed at 22:00: this is the final summary.')).toBeTruthy();
    expect(server.requests('GET /housekeeping/admin/log-status')[0].query).toEqual({ date: '2026-11-24', slot: 'evening' });
  });

  it('a room attendant who reaches an admin path sees the forbidden state, and nothing is asked', async () => {
    const { server } = await start(['hk.access', 'hk.menu', 'hk.attendant', 'hk.room_service']);
    for (const path of ['/m/hk/admin', '/m/hk/admin/rooms', '/m/hk/admin/log-status?date=2026-11-24&slot=morning']) {
      await go(path);
      expect(await screen.findByTestId('hk-admin-forbidden')).toBeTruthy();
    }
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});
