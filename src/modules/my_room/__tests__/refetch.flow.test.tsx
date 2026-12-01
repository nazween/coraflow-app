/**
 * When My Room reads again (acceptance 4): on a change notice of the module, through the whole shell and the real registry with this
 * module's own manifest; when the screen comes back into focus; when the app returns to the foreground; and every time the screen is
 * opened, which is what a tap on an accommodation push does (the shell opens `/m/my_room`). Never on a timer.
 */
import { focusManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, createTestQueryClient, fakeNotice, fakeSocket, ok, renderWithApp, type ScreenHarness } from '@/testing';

import { HOME_SUMMARY, MY_ROOM_KEY } from '../keys';
import manifest from '../module';
import { MyRoomScreen } from '../screens/MyRoomScreen';
import { MY_ROOM } from '../testing/model';
import { fakeNavigation } from '../testing/navigation';
import { openRoom, withNavigation } from '../testing/open';
import { CAPS, NOW, answer, iAmCaptainAnswer, installRoomRoute, roomAnswer } from '../testing/portal';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

const SETTINGS = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };

beforeEach(() => resetNetMonitor());

async function settle(ms = 120) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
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

/** The screen on the air, with a portal whose answer the test can change between calls. */
async function startLive() {
  const state = { room: roomAnswer() };
  const server = createFakeServer();
  server.get('/me/room', () => ok({ room: state.room }));
  const client = createTestQueryClient();
  client.setQueryData(HOME_SUMMARY, { data: { cards: [] }, meta: {} });
  client.setQueryData(['notification', 'counts'], { data: { counts: {}, badge: 0, rows: [] }, meta: {} });

  const app = await renderWithApp(<MyRoomScreen now={NOW} />, {
    session: 'employee',
    caps: CAPS,
    server,
    client,
    manifests: [manifest],
    settings: SETTINGS,
    noJitter: true,
  });
  await screen.findByTestId('my-room-hero');
  const socket = await goLive(app);
  await settle();
  return { app, server, state, client, socket };
}

describe('a change notice', () => {
  it('my_room / room reads the room again: the screen shows a captain change made on the website', async () => {
    const { server, state, socket } = await startLive();
    const before = server.requests('GET /me/room').length;
    expect(screen.getByText("Test Person 0001 is this week's captain")).toBeTruthy();

    // The weekly rotation, or a manager on the website.
    state.room = iAmCaptainAnswer();
    socket.emit([fakeNotice('my_room', 'room', null, 'updated', 7001)]);

    await waitFor(() => expect(server.requests('GET /me/room')).toHaveLength(before + 1));
    expect(await screen.findByText("You are this week's captain")).toBeTruthy();
  });

  it("makes Home's summary stale too (its room card and tile show this room), and leaves the Inbox counts alone", async () => {
    const { client, socket } = await startLive();

    socket.emit([fakeNotice('my_room', 'room', null, 'updated', 7002)]);

    await waitFor(() => expect(client.getQueryState(HOME_SUMMARY)?.isInvalidated).toBe(true));
    expect(client.getQueryState(['notification', 'counts'])?.isInvalidated).toBe(false);
  });

  it('of another module leaves the room alone', async () => {
    const { server, socket } = await startLive();
    const before = server.requests('GET /me/room').length;

    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved', 7003)]);
    await settle(250);

    expect(server.requests('GET /me/room')).toHaveLength(before);
  });
});

describe('opening the screen', () => {
  it('reads the room again every time, even when the saved copy is a few seconds old', async () => {
    const client = createTestQueryClient();
    // The saved copy names somebody else as captain ...
    client.setQueryData(MY_ROOM_KEY, { data: MY_ROOM, meta: {} }, { updatedAt: Date.now() - 5_000 });
    // ... and the portal has rotated since.
    const server = createFakeServer();
    installRoomRoute(server, () => ok(answer(iAmCaptainAnswer())));

    await openRoom({ server, client });

    expect(await screen.findByText("You are this week's captain")).toBeTruthy();
    expect(server.requests('GET /me/room')).toHaveLength(1);
  });

  it('reads once per opening, and never on a timer while it stays open', async () => {
    const { server } = await openRoom();
    await screen.findByTestId('my-room-hero');

    await settle(400);

    expect(server.requests('GET /me/room')).toHaveLength(1);
  });
});

describe('coming back to the screen', () => {
  it('reads again when the screen is focused again (the screen on top of it was closed)', async () => {
    const navigation = fakeNavigation();
    const { server } = await openRoom({}, withNavigation(navigation));
    await screen.findByTestId('my-room-hero');
    const before = server.requests('GET /me/room').length;

    await act(async () => {
      navigation.blur();
    });
    await settle(200);
    expect(server.requests('GET /me/room')).toHaveLength(before);

    await act(async () => {
      navigation.focus();
    });

    await waitFor(() => expect(server.requests('GET /me/room')).toHaveLength(before + 1));
  });

  it('reads again when the person leaves the app and comes back', async () => {
    const { server } = await openRoom();
    await screen.findByTestId('my-room-hero');
    const before = server.requests('GET /me/room').length;

    // What the shell's focus manager does when the app goes to the background and returns.
    await act(async () => {
      focusManager.setFocused(false);
    });
    await settle(200);
    expect(server.requests('GET /me/room')).toHaveLength(before);

    await act(async () => {
      focusManager.setFocused(true);
    });

    await waitFor(() => expect(server.requests('GET /me/room')).toHaveLength(before + 1));
  });
});
