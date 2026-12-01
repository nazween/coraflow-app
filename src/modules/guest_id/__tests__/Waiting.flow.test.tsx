/**
 * The Waiting screen through the harness (acceptance 5): it refreshes on a guest_id notice from the portal and every 15 seconds
 * while it is visible, and moves to the guests by itself when the status becomes approved. The relay is the fake socket; the
 * 15 second timer runs on fake time.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { secure } from '@/lib/storage';
import { createFakeServer, fakeNotice, fakeSocket, renderWithApp, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { GateScreen } from '../screens/GateScreen';
import { WAITING_REFRESH_MS, waitingInterval } from '../hooks';
import { SECRET, installGuestIdRoutes, type GuestPortal } from '../testing/portal';

// The app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

const CAPS = ['guest_id.access', 'guest_id.menu'];
const SECRET_NAME = 'guestIdDevice.TEST0001';
const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };

const WAITING = 'Waiting for an Admin to approve this phone';

async function openWaiting(overrides: Partial<GuestPortal> = {}, options: { socket?: boolean } = {}) {
  const server = createFakeServer();
  const portal = installGuestIdRoutes(server, { status: 'pending', emailVerified: true, ...overrides });
  await secure.set(SECRET_NAME, SECRET);
  const app = await renderWithApp(<GateScreen />, {
    session: 'admin',
    caps: CAPS,
    server,
    manifests: [manifest],
    settings: options.socket ? WITH_SOCKET : undefined,
    noJitter: true,
  });
  await screen.findByText(WAITING);
  return { app, server, portal };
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

describe('the refresh rule', () => {
  it('is every 15 seconds, only while the phone waits for an Admin and the screen is visible', () => {
    const waiting = { status: 'pending', email_verified: true, device: null } as const;
    expect(WAITING_REFRESH_MS).toBe(15_000);
    expect(waitingInterval(waiting, true)).toBe(15_000);
    expect(waitingInterval(waiting, false)).toBe(false);
    expect(waitingInterval({ ...waiting, email_verified: false }, true)).toBe(false);
    expect(waitingInterval({ ...waiting, status: 'approved' }, true)).toBe(false);
    expect(waitingInterval({ ...waiting, status: 'revoked' }, true)).toBe(false);
    expect(waitingInterval(undefined, true)).toBe(false);
  });
});

describe('Waiting', () => {
  it('moves to the guests by itself when a guest_id notice says the phone was approved', async () => {
    const { app, server, portal } = await openWaiting({}, { socket: true });
    const socket = await goLive(app);
    expect(server.requests('GET /guest-id/devices/me')).toHaveLength(1);

    portal.status = 'approved';
    await act(async () => {
      socket.emit([fakeNotice('guest_id', 'device', 7, 'approved')]);
    });

    expect(await screen.findByTestId('guest-id-guests-screen')).toBeTruthy();
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(server.requests('GET /guest-id/devices/me').length).toBeGreaterThanOrEqual(2);
  });

  it('moves to Refused when a notice says the phone was rejected', async () => {
    const { app, portal } = await openWaiting({}, { socket: true });
    const socket = await goLive(app);

    portal.status = 'rejected';
    await act(async () => {
      socket.emit([fakeNotice('guest_id', 'device', 7, 'rejected')]);
    });

    expect(await screen.findByText('This phone was not approved')).toBeTruthy();
  });

  it('checks on "Check now" and moves on when the status has changed', async () => {
    const { server, portal } = await openWaiting();
    portal.status = 'approved';

    await fireEvent.press(screen.getByRole('button', { name: 'Check now' }));

    expect(await screen.findByTestId('guest-id-guests-screen')).toBeTruthy();
    expect(server.requests('GET /guest-id/devices/me').length).toBeGreaterThanOrEqual(2);
  });

  it('stays on Waiting while the portal still says pending', async () => {
    const { server } = await openWaiting();

    await fireEvent.press(screen.getByRole('button', { name: 'Check now' }));
    await waitFor(() => expect(server.requests('GET /guest-id/devices/me')).toHaveLength(2));

    expect(screen.getByText(WAITING)).toBeTruthy();
    expect(screen.queryByTestId('guest-id-guests-screen')).toBeNull();
  });
});

describe('after approval', () => {
  it('moves from the guests to Refused when a notice says an Admin revoked the phone', async () => {
    const server = createFakeServer();
    const portal = installGuestIdRoutes(server, { status: 'approved' });
    await secure.set(SECRET_NAME, SECRET);
    const app = await renderWithApp(<GateScreen />, {
      session: 'admin',
      caps: CAPS,
      server,
      manifests: [manifest],
      settings: WITH_SOCKET,
      noJitter: true,
    });
    await screen.findByTestId('guest-row-room:101');
    const socket = await goLive(app);

    portal.status = 'revoked';
    await act(async () => {
      socket.emit([fakeNotice('guest_id', 'device', 7, 'revoked')]);
    });

    expect(await screen.findByText('This phone no longer has access')).toBeTruthy();
    expect(screen.queryByTestId('guest-id-guests-screen')).toBeNull();
  });
});

describe('the 15 second refresh', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks again every 15 seconds while visible, and goes to the guests when approved', async () => {
    // Time is ours from the start, so the screen's timer is made on the fake clock; it still moves with the real one.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'], advanceTimers: true });
    const { server, portal } = await openWaiting();
    const asked = () => server.requests('GET /guest-id/devices/me').length;
    expect(asked()).toBe(1);

    portal.status = 'approved';
    await act(async () => {
      await jest.advanceTimersByTimeAsync(WAITING_REFRESH_MS + 100);
    });

    await waitFor(() => expect(asked()).toBeGreaterThanOrEqual(2));
    expect(await screen.findByTestId('guest-id-guests-screen')).toBeTruthy();
  });

  it('does not ask while the app is in the background', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'], advanceTimers: true });
    const { app, server } = await openWaiting();
    await app.appState.set('background');
    const before = server.requests('GET /guest-id/devices/me').length;

    await act(async () => {
      await jest.advanceTimersByTimeAsync(WAITING_REFRESH_MS * 3);
    });

    expect(server.requests('GET /guest-id/devices/me')).toHaveLength(before);
  });
});
