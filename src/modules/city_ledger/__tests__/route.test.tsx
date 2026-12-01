/**
 * The routes of the City Ledger through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. `/m/city_ledger` is the person's own ledger (Home's card and tile open it) and an administrator's All staff list;
 * `/m/city_ledger/admin` always opens All staff (the forbidden state without city_ledger.admin); `/m/city_ledger/admin/[staffId]` is one
 * person's charges, for the period in the link. The Apps tab has a tile for a person who holds city_ledger.menu.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { currentPeriodMonth } from '@/features/opskit';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoleName, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { patient } from '../testing/open';
import { CAPS_ADMIN, CAPS_STAFF, createPortalState, installLedgerRoutes, runningCharges } from '../testing/portal';

patient();
beforeEach(() => resetNetMonitor());

/** The portal, whatever day the test runs on: its running period is the real one. */
function portal() {
  const running = currentPeriodMonth();
  const state = createPortalState({ running, mine: { [running]: runningCharges() } });
  const server = createFakeServer();
  installLedgerRoutes(server, state);
  return { server, state, running };
}

async function open(url: string, options: { session?: RoleName; caps?: string[] } = {}) {
  const { server, running } = portal();
  const app: RoutedHarness = await renderApp({
    session: options.session ?? 'employee',
    caps: options.caps ?? CAPS_STAFF,
    server,
    manifests: [manifest],
  });
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(url as never);
  });
  return { app, server, running };
}

describe('/m/city_ledger', () => {
  it('opens the person\'s own ledger for a staff member, with the amount, the gauge and the charges', async () => {
    const { server, running } = await open('/m/city_ledger');

    expect(await screen.findByTestId('ledger-screen')).toBeTruthy();
    expect(await screen.findByText('Spent this period')).toBeTruthy();
    expect(await screen.findByTestId('ledger-gauge')).toBeTruthy();
    expect(await screen.findByTestId('ledger-charges-row-101')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'All staff' })).toBeNull();
    expect(server.requests('GET /city-ledger')[0].query.month).toBe(running);
    expect(server.requests('GET /admin/city-ledger')).toHaveLength(0);
  });

  it('opens on All staff for a ledger administrator, who can switch to Mine', async () => {
    const { server } = await open('/m/city_ledger', { session: 'admin', caps: CAPS_ADMIN });

    expect(await screen.findByTestId('ledger-admin-summary')).toBeTruthy();
    expect(await screen.findByTestId('ledger-staff-TEST0001')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All staff' }).props.accessibilityState.checked).toBe(true);
    expect(server.requests('GET /city-ledger')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('radio', { name: 'Mine' }));
    expect(await screen.findByTestId('ledger-gauge')).toBeTruthy();
  });

  it('opens on Mine for an administrator when the link says ?pane=mine', async () => {
    await open('/m/city_ledger?pane=mine', { session: 'admin', caps: CAPS_ADMIN });

    expect(await screen.findByTestId('ledger-gauge')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Mine' }).props.accessibilityState.checked).toBe(true);
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const { app } = await open('/m/city_ledger');
    await screen.findByTestId('ledger-gauge');
    expect(app.pathname()).toBe('/m/city_ledger');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('ledger-screen')).toBeNull();
  });
});

describe('/m/city_ledger/admin', () => {
  it('opens the All staff pane for a ledger administrator', async () => {
    const { server } = await open('/m/city_ledger/admin', { session: 'admin', caps: CAPS_ADMIN });

    expect(await screen.findByTestId('ledger-staff-TEST0001')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All staff' }).props.accessibilityState.checked).toBe(true);
    expect(server.requests('GET /admin/city-ledger')).toHaveLength(1);
  });

  it('is the forbidden state without city_ledger.admin, and asks the server for nothing', async () => {
    const { server } = await open('/m/city_ledger/admin');

    expect(await screen.findByTestId('ledger-forbidden')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger')).toHaveLength(0);
    expect(server.requests('GET /city-ledger')).toHaveLength(0);
  });

  it('opens a person\'s charges from a row, for the period of the list', async () => {
    const { app, server, running } = await open('/m/city_ledger/admin', { session: 'admin', caps: CAPS_ADMIN });

    await fireEvent.press(await screen.findByTestId('ledger-staff-TEST0001'));

    expect(await screen.findByTestId('staff-ledger-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/city_ledger/admin/TEST0001');
    expect(await screen.findByTestId('staff-ledger-charges-row-201')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')[0].query.month).toBe(running);
  });
});

describe('/m/city_ledger/admin/[staffId]', () => {
  it('opens one person for the period in the link', async () => {
    const { server } = await open('/m/city_ledger/admin/TEST0001?month=2026-11', { session: 'admin', caps: CAPS_ADMIN });

    expect(await screen.findByText('Test Person One')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')[0].query.month).toBe('2026-11');
    expect(screen.getByText('21 Oct – 20 Nov')).toBeTruthy();
  });

  it('is the forbidden state without city_ledger.admin', async () => {
    const { server } = await open('/m/city_ledger/admin/TEST0001');

    expect(await screen.findByTestId('staff-ledger-forbidden')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')).toHaveLength(0);
  });
});

describe('the Apps tab', () => {
  it('has a tile for a person who holds city_ledger.menu, and the tile opens the ledger', async () => {
    const { server } = portal();
    const app = await renderApp({ session: 'employee', caps: CAPS_STAFF, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByText('City Ledger'));

    expect(await screen.findByTestId('ledger-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/city_ledger');
  });

  it('has no tile for a person without city_ledger.menu', async () => {
    const { server } = portal();
    await renderApp({ session: 'employee', caps: ['city_ledger.access'], server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('City Ledger')).toBeNull();
  });
});
