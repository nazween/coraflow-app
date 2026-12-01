/**
 * Change notices through the whole shell (master plan section 7), with the real registry holding the module's own manifest: a notice
 * "city_ledger / ledger / updated" (the sync agent, an amount edit, a limit change on another device) refreshes the person's ledger and
 * the All staff list that are on screen, and the Home summary; a notice of another module does not.
 */
import { act, screen, waitFor, within } from '@testing-library/react-native';

import { createFakeServer, fakeNotice, fakeSocket, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { LedgerScreen } from '../screens/LedgerScreen';
import { CAPS_ADMIN, NOW, createPortalState, installLedgerRoutes, tx, type PortalState } from '../testing/portal';
import { patient } from '../testing/open';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

patient();

const SETTINGS = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };

async function start(pane: 'mine' | 'all') {
  const server: FakeServer = createFakeServer();
  const state: PortalState = createPortalState();
  installLedgerRoutes(server, state);
  server.get('/home', ok({ cards: [] }));
  const app = await renderWithApp(<LedgerScreen now={NOW} initialPane={pane} />, {
    session: 'admin',
    caps: CAPS_ADMIN,
    server,
    manifests: [manifest],
    settings: SETTINGS,
    noJitter: true,
  });
  await screen.findByTestId(pane === 'mine' ? 'ledger-gauge' : 'ledger-staff-TEST0001');
  return { app, server, state };
}

async function settle(app: ScreenHarness, ms = 80) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

describe('a ledger notice', () => {
  it('refreshes the person\'s own ledger on screen: a new charge from the sync agent shows up', async () => {
    const { app, server, state } = await start('mine');
    await waitFor(() => expect(screen.getByTestId('ledger-amount').props.children).toBe('$51.20'));
    const socket = await goLive(app);
    await settle(app);
    const before = server.requests('GET /city-ledger').length;

    state.mine['2026-12'] = [tx({ id: 104, posted_at: '2026-11-22T09:30:00+05:00', amount: 20, check_num: '48400', items: ['Test item'] }), ...state.mine['2026-12']];
    socket.emit([fakeNotice('city_ledger', 'ledger', null, 'updated', 5001)]);

    await waitFor(() => expect(server.requests('GET /city-ledger').length).toBe(before + 1));
    await waitFor(() => expect(screen.getByTestId('ledger-amount').props.children).toBe('$71.20'));
    expect(await screen.findByTestId('ledger-charges-row-104')).toBeTruthy();
    // 71.20 of 60.00 is over the limit.
    expect(screen.getByText('119% of your $60.00 limit')).toBeTruthy();
  });

  it('refreshes the All staff list on screen', async () => {
    const { app, server, state } = await start('all');
    const socket = await goLive(app);
    await settle(app);
    const before = server.requests('GET /admin/city-ledger').length;

    state.staff[1].amount = 10;
    socket.emit([fakeNotice('city_ledger', 'ledger', null, 'updated', 5002)]);

    await waitFor(() => expect(server.requests('GET /admin/city-ledger').length).toBe(before + 1));
    await waitFor(() => expect(within(screen.getByTestId('ledger-staff-TEST0002')).getByText('$10.00')).toBeTruthy());
  });

  it('does nothing for a notice of another module', async () => {
    const { app, server } = await start('mine');
    const socket = await goLive(app);
    await settle(app);
    const before = server.requests('GET /city-ledger').length;

    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved', 5003)]);
    await settle(app, 150);

    expect(server.requests('GET /city-ledger').length).toBe(before);
  });
});
