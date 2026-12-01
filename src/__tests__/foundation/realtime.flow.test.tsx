/**
 * Realtime through the whole shell (master plan section 7, review focus 2): the real settings read, the real realtime
 * manager the shell makes for the signed-in person, the real query cache, the real module registry. Only the relay
 * (`pusher-js` replaced by the fake client of `src/testing/socket`), the network (the fake server) and the phone's
 * foreground state are fake.
 *
 *   a socket event with two notices invalidates only the mounted queries of those modules
 *   two events with the same version are both applied; only the very same notice twice is dropped
 *   realtime.socket false with versions true: the pulse produces the same invalidation
 *   realtime.versions false: nothing runs
 *   the relay switched off while the socket is live: the app keeps working from the pulse
 */
import { act, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { api } from '@/lib/api';
import { fakeManifest } from '@/lib/modules/testing';
import { keys, useApiQuery } from '@/lib/query';
import { createFakeServer, fakeNotice, fakeSocket, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };
const PULSE_ONLY = { realtime: { versions: true, socket: false, poll_seconds: 30, ...RELAY } };
const SWITCHED_OFF = { realtime: { versions: false, socket: false, poll_seconds: 30, ...RELAY } };

/** The three screens that are open, with the route each one reads. A fourth module (task) is only cached, not mounted. */
const SCREENS = [
  { module: 'exit_pass', path: '/exit-passes' },
  { module: 'feed', path: '/feed-posts' },
  { module: 'calendar', path: '/calendar-events' },
] as const;

function Mounted({ module, path }: { module: string; path: string }) {
  const query = useApiQuery(keys(module).list(), ({ signal }) => api.get<unknown[]>(path, { signal }));
  return <Text>{`${module}:${query.data ? query.data.data.length : '...'}`}</Text>;
}

function OpenScreens() {
  return (
    <>
      {SCREENS.map((screen) => (
        <Mounted key={screen.module} {...screen} />
      ))}
    </>
  );
}

const manifests = () => ['exit_pass', 'feed', 'calendar', 'task'].map((id) => fakeManifest(id));

function realtimeServer() {
  const server = createFakeServer();
  for (const { path } of SCREENS) server.get(path, ok([{ id: 1 }]));
  server.get('/tasks', ok([]));
  return server;
}

const reads = (server: FakeServer) => ({
  exit_pass: server.requests('GET /exit-passes').length,
  feed: server.requests('GET /feed-posts').length,
  calendar: server.requests('GET /calendar-events').length,
  tasks: server.requests('GET /tasks').length,
});

const BASELINE = { exit_pass: 1, feed: 1, calendar: 1, tasks: 0 };

type Settings = typeof WITH_SOCKET | typeof PULSE_ONLY | typeof SWITCHED_OFF;

async function startApp(settings: Settings, server = realtimeServer()): Promise<{ app: ScreenHarness; server: FakeServer }> {
  const app = await renderWithApp(<OpenScreens />, { server, session: 'employee', manifests: manifests(), settings, noJitter: true });
  // Every open screen has loaded once. A cached query of a module nobody has open: it must never be fetched by a notice.
  await waitFor(() => expect(reads(server)).toEqual(BASELINE));
  app.client.setQueryData(keys('task').list(), { data: [], meta: {} });
  return { app, server };
}

/** Lets the app and the network settle, so that "nothing more happened" is a fair thing to check. */
async function settle(app: ScreenHarness, ms = 80) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

/** The socket of the signed-in person, brought up and subscribed: the app counts it as live and stops polling. */
async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

const taskIsInvalidated = (app: ScreenHarness) => app.client.getQueryState(keys('task').list())?.isInvalidated === true;

describe('the socket is live (realtime.versions and realtime.socket both on)', () => {
  it('opens one private channel for the signed-in person, authorised with their own token', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    expect(socket.pusher.key).toBe(RELAY.key);
    expect(socket.pusher.options).toMatchObject({ wsHost: RELAY.host, wssPort: 443, forceTLS: true });
    expect([...socket.pusher.channels.keys()]).toEqual([`private-user.${app.me?.user.id}`]);
    const auth = server.requests('POST /broadcasting/auth');
    expect(auth).toHaveLength(1);
    expect(auth[0]).toMatchObject({ bearer: app.token, body: { socket_id: '1234.5678', channel_name: `private-user.${app.me?.user.id}` }, status: 200 });
    // One pulse at start-up closes the gap; while the socket is live there is no polling after it.
    expect(server.requests('GET /sync/pulse')).toHaveLength(1);
  });

  it('an event with two notices invalidates only the mounted queries of those modules', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    // exit_pass and feed are open; task is only cached; calendar is open but not named by the event.
    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved', 2001), fakeNotice('feed', 'post', 3, 'created', 2001), fakeNotice('task', 'task', 5, 'updated', 2001)]);
    await waitFor(() => expect(reads(server)).toMatchObject({ exit_pass: 2, feed: 2 }));
    await settle(app);

    // Each open query of a named module refetched once; the open query of the other module did not; the cached one that no
    // screen shows was only marked stale (it refetches when a screen mounts it), never downloaded.
    expect(reads(server)).toEqual({ exit_pass: 2, feed: 2, calendar: 1, tasks: 0 });
    expect(taskIsInvalidated(app)).toBe(true);
    expect(app.client.getQueryState(keys('calendar').list())?.isInvalidated).toBe(false);
    // The refetch is a plain read with the person's own token.
    expect(server.requests('GET /exit-passes').every((request) => request.bearer === app.token)).toBe(true);
  });

  it('a notice about one record makes stale the list, the detail and the counts of its module, and nothing else', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);
    app.client.setQueryData(keys('exit_pass').detail(12), { data: { id: 12 }, meta: {} });
    app.client.setQueryData(keys('exit_pass').detail(99), { data: { id: 99 }, meta: {} });
    app.client.setQueryData(keys('exit_pass').counts(), { data: { waiting: 1 }, meta: {} });

    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved', 2002)]);
    await waitFor(() => expect(reads(server).exit_pass).toBe(2));
    await settle(app);

    const invalidated = (key: readonly unknown[]) => app.client.getQueryState(key)?.isInvalidated;
    expect(invalidated(keys('exit_pass').detail(12))).toBe(true);
    expect(invalidated(keys('exit_pass').counts())).toBe(true);
    expect(invalidated(keys('exit_pass').detail(99))).toBe(false);
    expect(reads(server)).toMatchObject({ feed: 1, calendar: 1 });
  });

  it('two events with the same version are both applied; only the very same notice twice is dropped', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved', 5000)]);
    await waitFor(() => expect(reads(server).exit_pass).toBe(2));
    // Version 5000 again, another module: a version orders events, it does not identify them.
    socket.emit([fakeNotice('feed', 'post', 3, 'created', 5000)]);
    await waitFor(() => expect(reads(server).feed).toBe(2));
    // Version 5000 again, the same module, another record.
    socket.emit([fakeNotice('exit_pass', 'pass', 13, 'approved', 5000)]);
    await waitFor(() => expect(reads(server).exit_pass).toBe(3));
    // A version below the highest seen is still a new notice.
    socket.emit([fakeNotice('feed', 'post', 4, 'created', 4000)]);
    await waitFor(() => expect(reads(server).feed).toBe(3));

    // The very same notice (module, entity, id, action and version) again: dropped.
    socket.emit([fakeNotice('exit_pass', 'pass', 13, 'approved', 5000)]);
    await settle(app);
    expect(reads(server)).toEqual({ exit_pass: 3, feed: 3, calendar: 1, tasks: 0 });
  });

  it('the relay switched off while the socket is live: the socket closes and the pulse takes over', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);
    const pusher = socket.pusher;
    expect(server.requests('GET /sync/pulse')).toHaveLength(1);

    // The operator switches the relay off (realtime.relay_enabled): settings now say versions on, socket off. A `settings`
    // notice is how the phone hears about it.
    server.setSettings({ realtime: { socket: false } });
    socket.emit([fakeNotice('settings', 'app', null, 'updated', 6000)]);

    await waitFor(() => expect(pusher.disconnectCalls).toBeGreaterThan(0));
    await waitFor(() => expect(server.requests('GET /sync/pulse').length).toBeGreaterThanOrEqual(2));

    // From now on a version bump on the server reaches the open screen through the pulse, with no socket at all.
    server.setVersion('exit_pass', 7000);
    await app.appState.set('background');
    await app.appState.set('active');
    await waitFor(() => expect(reads(server).exit_pass).toBe(2));
    await settle(app);
    expect(reads(server)).toMatchObject({ feed: 1, calendar: 1 });
  });
});

describe('realtime.socket false, realtime.versions true: the pulse alone', () => {
  it('opens no socket, asks the pulse at start-up, and a version above the last one invalidates only the mounted queries of that module', async () => {
    const { app, server } = await startApp(PULSE_ONLY);
    const socket = fakeSocket(app.me?.user.id ?? 0);

    // No relay at all: no client made, no channel authorised.
    await waitFor(() => expect(server.requests('GET /sync/pulse')).toHaveLength(1));
    expect(socket.exists).toBe(false);
    expect(server.requests('POST /broadcasting/auth')).toHaveLength(0);
    expect(server.requests('GET /sync/pulse')[0].bearer).toBe(app.token);

    // The server's versions move: exit_pass, feed and task (cached, not open). The phone comes back to the foreground.
    server.setVersion('exit_pass', 8001);
    server.setVersion('feed', 8002);
    server.setVersion('task', 8003);
    await app.appState.set('background');
    await app.appState.set('active');

    // The same invalidation the socket event made: open screens of the changed modules refetch once, the rest do not.
    await waitFor(() => expect(reads(server)).toMatchObject({ exit_pass: 2, feed: 2 }));
    await settle(app);
    expect(reads(server)).toEqual({ exit_pass: 2, feed: 2, calendar: 1, tasks: 0 });
    expect(taskIsInvalidated(app)).toBe(true);
    expect(socket.exists).toBe(false);
  });

  it('a pulse value that is not above the last one seen changes nothing, a higher one for one module changes only that module', async () => {
    const { app, server } = await startApp(PULSE_ONLY);
    await waitFor(() => expect(server.requests('GET /sync/pulse')).toHaveLength(1));
    server.setVersion('exit_pass', 9000);
    server.setVersion('feed', 9000);
    await app.appState.set('background');
    await app.appState.set('active');
    await waitFor(() => expect(reads(server)).toMatchObject({ exit_pass: 2, feed: 2 }));

    // Back to the foreground with the same versions: the pulse is asked, nothing is invalidated.
    const pulses = server.requests('GET /sync/pulse').length;
    await app.appState.set('background');
    await app.appState.set('active');
    await waitFor(() => expect(server.requests('GET /sync/pulse').length).toBe(pulses + 1));
    await settle(app);
    expect(reads(server)).toEqual({ exit_pass: 2, feed: 2, calendar: 1, tasks: 0 });

    server.setVersion('feed', 9001);
    await app.appState.set('background');
    await app.appState.set('active');
    await waitFor(() => expect(reads(server).feed).toBe(3));
    await settle(app);
    expect(reads(server)).toEqual({ exit_pass: 2, feed: 3, calendar: 1, tasks: 0 });
  });

  it('a module the pulse names that no screen shows is not fetched', async () => {
    const { app, server } = await startApp(PULSE_ONLY);
    await waitFor(() => expect(server.requests('GET /sync/pulse')).toHaveLength(1));
    server.setVersion('task', 9100);
    await app.appState.set('background');
    await app.appState.set('active');
    await waitFor(() => expect(server.requests('GET /sync/pulse')).toHaveLength(2));
    await waitFor(() => expect(taskIsInvalidated(app)).toBe(true));
    await settle(app);
    expect(reads(server)).toEqual(BASELINE);
  });
});

describe('realtime.versions false', () => {
  it('nothing runs: no socket, no pulse, no channel authorisation, and a changed version reaches nobody', async () => {
    // The relay is configured and the socket flag is on, but the master switch is off: the app must not look at either.
    const { app, server } = await startApp({ realtime: { ...SWITCHED_OFF.realtime, socket: true } });
    const socket = fakeSocket(app.me?.user.id ?? 0);

    server.setVersion('exit_pass', 9500);
    await app.appState.set('background');
    await app.appState.set('active');
    await settle(app, 200);

    expect(socket.exists).toBe(false);
    expect(server.requests('GET /sync/pulse')).toHaveLength(0);
    expect(server.requests('POST /broadcasting/auth')).toHaveLength(0);
    expect(reads(server)).toEqual(BASELINE);
  });

  it('switching the versions off while running stops the pulse and closes the socket', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);
    const pusher = socket.pusher;

    server.setSettings({ realtime: { versions: false, socket: false } });
    socket.emit([fakeNotice('settings', 'app', null, 'updated', 6500)]);
    await waitFor(() => expect(pusher.disconnectCalls).toBeGreaterThan(0));
    await settle(app);

    const pulses = server.requests('GET /sync/pulse').length;
    server.setVersion('exit_pass', 9600);
    await app.appState.set('background');
    await app.appState.set('active');
    await settle(app, 200);
    expect(server.requests('GET /sync/pulse')).toHaveLength(pulses);
    expect(reads(server)).toEqual(BASELINE);
  });
});
