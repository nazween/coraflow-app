/**
 * The three routes of the approver side through the real app: the route files, the boot gate and the navigator, with the module's
 * own manifest installed. /m/wifi/requests is where the push for a new device request lands; /m/wifi/admin and
 * /m/wifi/admin/user/[staffId] are the staff WiFi codes and one person's code. The two admin routes answer the no-access state for a
 * person without wifi.admin; /m/wifi/requests shows that person the ordinary staff WiFi screen instead (acceptance 1: without
 * wifi.admin nothing changes), since the same push route can reach a phone whose approver capability has just gone.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../../module';
import { installWifiRoutes } from '../../testing/portal';
import { APPROVER_CAPS, STAFF_CAPS } from '../testing/open';
import { forgetPeople } from '../people';
import { installAdminRoutes } from '../testing/portal';

jest.mock('../../copy', () => ({ copyText: jest.fn() }));

beforeEach(() => {
  resetNetMonitor();
  forgetPeople();
});

function portalServer(approver: boolean) {
  const server = createFakeServer();
  installWifiRoutes(server, { isApprover: approver, pendingRequests: approver ? 3 : 0 });
  installAdminRoutes(server);
  return server;
}

async function start(approver: boolean) {
  const app = await renderApp({
    session: 'employee',
    caps: approver ? APPROVER_CAPS : STAFF_CAPS,
    server: portalServer(approver),
    manifests: [manifest],
  });
  await screen.findByTestId('tabs-layout');
  return app;
}

async function go(app: RoutedHarness, route: string, expected: string) {
  await act(async () => {
    router.push(route as never);
  });
  expect(app.pathname()).toBe(expected);
}

describe('/m/wifi/requests', () => {
  it('opens the WiFi screen on its Requests pane for the approver account', async () => {
    const app = await start(true);

    await go(app, '/m/wifi/requests', '/m/wifi/requests');

    expect(await screen.findByTestId('wifi-requests-list')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Requests, 3 waiting' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('wifi-screen')).toBeTruthy();
  });

  it('opens the ordinary staff view for a person who is not the approver', async () => {
    const app = await start(false);

    await go(app, '/m/wifi/requests', '/m/wifi/requests');

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-pane-control')).toBeNull();
    expect(screen.queryByTestId('wifi-requests-list')).toBeNull();
  });

  it('is reached from the plain WiFi screen too: /m/wifi shows the control for the approver and starts on My WiFi', async () => {
    const app = await start(true);

    await go(app, '/m/wifi', '/m/wifi');

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.getByTestId('wifi-pane-control')).toBeTruthy();
  });

  it('opens the staff WiFi codes from the link row', async () => {
    const app = await start(true);
    await go(app, '/m/wifi/requests', '/m/wifi/requests');
    await screen.findByTestId('wifi-codes-link');

    await fireEvent.press(screen.getByTestId('wifi-codes-link'));

    expect(await screen.findByTestId('wifi-codes-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/wifi/admin');
  });
});

describe('/m/wifi/admin', () => {
  it('opens the staff WiFi codes, and a row opens that person under their name', async () => {
    const app = await start(true);

    await go(app, '/m/wifi/admin', '/m/wifi/admin');
    expect(await screen.findByTestId('wifi-codes-list')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('wifi-code-row-201'));

    expect(await screen.findByTestId('wifi-user-code-card')).toBeTruthy();
    expect(app.pathname()).toBe('/m/wifi/admin/user/TEST0101');
    // The name and department that travelled with the row title the screen.
    expect(screen.getByText('Ali Testson')).toBeTruthy();
    expect(screen.getByText('TEST0101 · Housekeeping')).toBeTruthy();
  });

  it('answers the no-access state for a person without wifi.admin', async () => {
    const app = await start(false);

    await go(app, '/m/wifi/admin', '/m/wifi/admin');

    expect(await screen.findByTestId('wifi-codes-forbidden')).toBeTruthy();
  });

  it('leaves through the Back button', async () => {
    const app = await start(true);
    await go(app, '/m/wifi/admin', '/m/wifi/admin');
    await screen.findByTestId('wifi-codes-list');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('wifi-codes-screen')).toBeNull();
  });
});

describe('/m/wifi/admin/user/[staffId]', () => {
  it('opens one person\'s code from the staff ID in the route and ignores a name or department in the query', async () => {
    const app = await start(true);

    await go(app, '/m/wifi/admin/user/TEST0102?name=Ali%20Testson&department=Housekeeping', '/m/wifi/admin/user/TEST0102');

    expect(await screen.findByTestId('wifi-user-code-card')).toBeTruthy();
    // TEST0102's own code (its MAC lock is on), under no one's name: the name in the query is someone else's.
    expect(screen.getByRole('switch', { name: 'MAC lock' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText('WiFi code')).toBeTruthy();
    expect(screen.getByText('TEST0102')).toBeTruthy();
    expect(screen.queryByText(/Ali Testson/)).toBeNull();
    expect(screen.queryByText(/Housekeeping/)).toBeNull();

    await fireEvent.press(screen.getByTestId('wifi-user-reset'));
    expect(await screen.findByText('Reset this WiFi code?')).toBeTruthy();
    expect(screen.queryByText(/Ali Testson/)).toBeNull();
  });

  it('keeps the true name of a person the codes list showed, whatever name a later link carries', async () => {
    const app = await start(true);
    await go(app, '/m/wifi/admin', '/m/wifi/admin');
    await screen.findByTestId('wifi-codes-list');
    await fireEvent.press(screen.getByTestId('wifi-code-row-201'));
    await screen.findByTestId('wifi-user-code-card');

    await go(app, '/m/wifi/admin/user/TEST0101?name=Shaz%20Testova&department=Spa', '/m/wifi/admin/user/TEST0101');

    await waitFor(() => expect(screen.getAllByText('TEST0101 · Housekeeping').length).toBeGreaterThan(0));
    expect(screen.queryByText(/Shaz Testova/)).toBeNull();
    expect(screen.queryByText(/· Spa/)).toBeNull();
  });

  it('is titled "WiFi code" when the route has no name (a link or a push)', async () => {
    const app = await start(true);

    await go(app, '/m/wifi/admin/user/TEST0101', '/m/wifi/admin/user/TEST0101');

    expect(await screen.findByTestId('wifi-user-code-card')).toBeTruthy();
    expect(screen.getByText('WiFi code')).toBeTruthy();
  });

  it('answers the no-access state for a person without wifi.admin, and asks for nothing', async () => {
    const app = await start(false);

    await go(app, '/m/wifi/admin/user/TEST0101', '/m/wifi/admin/user/TEST0101');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    await waitFor(() => expect(app.server.requests('GET /wifi/admin/users/:staffId')).toHaveLength(0));
  });
});
