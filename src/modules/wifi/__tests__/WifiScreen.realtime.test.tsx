/**
 * A WiFi notice from the portal (acceptance 5 and 7): it ends the "updating" wait at once, without waiting for the 5 second check,
 * and refreshes the screen whenever the code, a device or a request changes on the web or on site. The relay is the fake socket.
 */
import { act, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { fakeNotice, fakeSocket, type ScreenHarness } from '@/testing';

import { openWifi } from '../testing/open';
import { TABLET } from '../testing/portal';

// The app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);
jest.mock('../copy', () => ({ copyText: jest.fn() }));

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };

beforeEach(() => resetNetMonitor());

async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

describe('a wifi notice', () => {
  it('ends the wait at once and shows the new code', async () => {
    const { app, portal, server } = await openWifi({ portal: { status: 'pending_sync' }, settings: WITH_SOCKET, noJitter: true });
    await screen.findByText('Updating your WiFi code…');
    const socket = await goLive(app);
    const reads = server.requests('GET /wifi').length;

    portal.applyReset();
    await act(async () => {
      socket.emit([fakeNotice('wifi', 'code', 7, 'updated')]);
    });

    expect(await screen.findByText('lagoon')).toBeTruthy();
    expect(screen.queryByText('Updating your WiFi code…')).toBeNull();
    expect(server.requests('GET /wifi').length).toBeGreaterThan(reads);
  });

  it('refreshes the devices when the on-site machine reports a sign-out', async () => {
    const { app, portal } = await openWifi({ settings: WITH_SOCKET, noJitter: true });
    await screen.findByText('2 of 2 in use');
    const socket = await goLive(app);

    portal.finishSignOut(TABLET.mac);
    await act(async () => {
      socket.emit([fakeNotice('wifi', 'device', null, 'updated')]);
    });

    expect(await screen.findByText('1 of 2 in use')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('wifi-device-AA:BB:CC:9C:21:7F')).toBeNull(), { timeout: 4000 });
  });

  it('shows a request as answered when the approver has decided it', async () => {
    const { app, portal } = await openWifi({
      portal: { pending: { id: 9, requested_limit: 3, created_at: new Date().toISOString() } },
      settings: WITH_SOCKET,
      noJitter: true,
    });
    expect(await screen.findByTestId('wifi-request-row')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    const socket = await goLive(app);

    // Approved: the limit went up and no request is waiting.
    portal.pending = null;
    portal.deviceLimit = 3;
    await act(async () => {
      socket.emit([fakeNotice('wifi', 'device_request', 9, 'approved')]);
    });

    expect(await screen.findByText('2 of 3 in use')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Pending')).toBeNull());
    expect(screen.getByRole('button', { name: /Request another device/ })).toBeTruthy();
  });
});
