/**
 * How the Inbox stays fresh until Wave B's exit-pass hooks send notices (wave A plan 3.1 and 3.3):
 *
 *   - the counts and the list are stale after 30 s and refetch when the app returns to the foreground and when the Inbox tab
 *     gains focus (which also covers a read made through the old API, which sends no notice), and only when stale;
 *   - a `notification` notice (socket or pulse) refetches both and puts a new row on screen;
 *   - a notice from another module that returns the counts key refetches the counts and not the list;
 *   - every pulse answer has the counts read again, so a pulse tick that reports nothing new still re-reads the counts, and
 *     never the list.
 *
 * (The last one is the shell's hook, task A-APP-90; its own rules are tested with the shell. This file shows only what it
 * means for the Inbox's reads.)
 */
import React from 'react';
import { act, configure, screen, waitFor } from '@testing-library/react-native';
import { focusManager } from '@tanstack/react-query';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import { createFakeServer, fakeNotice, fakeSocket, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import { resetIconBadgeMemo } from '../badge';
import notification from '../module';
import { resetNotificationOutboxState } from '../outbox';
import { InboxScreen } from '../screens/InboxScreen';
import { installNotifications, minutesBefore, row, type NotificationBackend } from '../testing/server';

// Jest hoists this above the imports: the app's realtime manager gets the fake relay client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 8000 });

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };
const PULSE_ONLY = { realtime: { versions: true, socket: false, poll_seconds: 30, ...RELAY } };

const LIST_KEY = ['notification', 'list'];
const COUNTS_KEY = ['notification', 'counts'];

// Nothing is written to disk here: a delayed write of one test's cache must not reach the next test.
const manifests = () => [
  { ...notification, persist: false },
  fakeManifest('exit_pass', { onNotice: () => [['exit_pass', 'list'], ['notification', 'counts']] }),
];

const reads = (server: FakeServer) => ({
  list: server.requests('GET /notifications').length,
  counts: server.requests('GET /inbox/counts').length,
});

interface Started {
  app: ScreenHarness;
  server: FakeServer;
  backend: NotificationBackend;
}

async function start(options: { settings?: Record<string, unknown>; navigation?: unknown } = {}): Promise<Started> {
  const server = createFakeServer();
  const backend = installNotifications(server, [
    row({ id: 1, title: 'First one', created_at: minutesBefore(1) }),
    row({ id: 2, title: 'Second one', created_at: minutesBefore(2) }),
  ]);
  const ui = (
    <ThemeProvider reduceMotion>
      <InboxScreen />
    </ThemeProvider>
  );
  const app = await renderWithApp(options.navigation ? <NavigationContext.Provider value={options.navigation as never}>{ui}</NavigationContext.Provider> : ui, {
    session: 'employee',
    caps: ['notification.access'],
    server,
    manifests: manifests(),
    settings: options.settings as never,
    noJitter: true,
  });
  await screen.findByText('Second one');
  await waitFor(() => expect(reads(server)).toEqual({ list: 1, counts: 1 }));
  return { app, server, backend };
}

/** Lets the app and the network settle, so that "nothing more happened" is a fair thing to check. */
async function settle(app: ScreenHarness, ms = 120) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

/** Makes both answers 31 seconds old, the way half a minute of waiting would. */
function age(app: ScreenHarness) {
  for (const key of [LIST_KEY, COUNTS_KEY]) {
    const cached = app.client.getQueryData(key);
    expect(cached).toBeTruthy();
    app.client.setQueryData(key, cached, { updatedAt: Date.now() - 31_000 });
  }
}

/** The app leaving the foreground and coming back, as TanStack's focus manager sees it (the foundation wires it to AppState). */
async function backFromBackground() {
  await act(async () => {
    focusManager.setFocused(false);
  });
  await act(async () => {
    focusManager.setFocused(true);
  });
}

/** A navigation object that can be focused and blurred, as a tab of a navigator is. */
function fakeNavigation() {
  const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
  let focused = true;
  const navigation = {
    isFocused: () => focused,
    addListener: (type: string, listener: () => void) => {
      listeners[type].add(listener);
      return () => listeners[type].delete(listener);
    },
  };
  const set = (value: boolean) =>
    act(async () => {
      focused = value;
      for (const listener of listeners[value ? 'focus' : 'blur']) listener();
    });
  return { navigation, set };
}

async function connect(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

beforeEach(() => {
  resetNetMonitor();
  resetIconBadgeMemo();
  resetNotificationOutboxState();
});
afterEach(() => {
  focusManager.setFocused(undefined);
});

describe('the two reads', () => {
  it('asks once for the list and once for the counts, and the counts live under the Inbox key as the server sent them', async () => {
    const { app } = await start();

    expect(app.client.getQueryState(LIST_KEY)?.status).toBe('success');
    expect(app.client.getQueryState(COUNTS_KEY)?.status).toBe('success');
    expect((app.client.getQueryData(COUNTS_KEY) as { data: unknown }).data).toEqual({ counts: { 'notification.unread': 2 }, badge: 2, rows: [] });
  });
});

describe('back from the background', () => {
  it('refetches both when they are more than 30 seconds old', async () => {
    const { app, server } = await start();
    age(app);

    await backFromBackground();

    await waitFor(() => expect(reads(server)).toEqual({ list: 2, counts: 2 }));
  });

  it('leaves them alone while they are fresh', async () => {
    const { app, server } = await start();

    await backFromBackground();
    await settle(app);

    expect(reads(server)).toEqual({ list: 1, counts: 1 });
  });
});

describe('the Inbox tab gaining focus', () => {
  it('refetches both when they are more than 30 seconds old', async () => {
    const tab = fakeNavigation();
    const { app, server } = await start({ navigation: tab.navigation });
    await tab.set(false);
    age(app);

    await tab.set(true);

    await waitFor(() => expect(reads(server)).toEqual({ list: 2, counts: 2 }));
  });

  it('does not refetch fresh answers, and does not refetch while the tab is away', async () => {
    const tab = fakeNavigation();
    const { app, server } = await start({ navigation: tab.navigation });

    await tab.set(false);
    age(app);
    await settle(app);
    expect(reads(server)).toEqual({ list: 1, counts: 1 });

    await tab.set(true);
    await waitFor(() => expect(reads(server)).toEqual({ list: 2, counts: 2 }));

    await tab.set(false);
    await tab.set(true);
    await settle(app);
    expect(reads(server)).toEqual({ list: 2, counts: 2 });
  });

  it('shows a read that was made through the old API (no notice) when the tab is looked at again', async () => {
    const tab = fakeNavigation();
    const { app, backend } = await start({ navigation: tab.navigation });
    expect(screen.getByTestId('notification-dot-1', { includeHiddenElements: true })).toBeTruthy();
    await tab.set(false);

    // The old app marked the first one read. Nothing told this phone.
    backend.rows[0].read_at = minutesBefore(0);
    age(app);
    await tab.set(true);

    await waitFor(() => expect(screen.queryByTestId('notification-dot-1', { includeHiddenElements: true })).toBeNull());
    expect(screen.getByTestId('notification-dot-2', { includeHiddenElements: true })).toBeTruthy();
  });

  it('does not poll: a screen that stays focused is not refetched when its answers turn 30 seconds old', async () => {
    const { app, server } = await start();
    age(app);
    await settle(app, 300);

    expect(reads(server)).toEqual({ list: 1, counts: 1 });
  });
});

describe('notices', () => {
  it('a notification notice refetches the list and the counts, and the new row appears', async () => {
    const { app, server, backend } = await start({ settings: WITH_SOCKET });
    const socket = await connect(app);

    backend.rows.unshift(row({ id: 3, title: 'Brand new one', created_at: minutesBefore(0) }));
    socket.emit([fakeNotice('notification', 'item', 3, 'created', 3001)]);

    expect(await screen.findByText('Brand new one')).toBeTruthy();
    await waitFor(() => expect(reads(server)).toEqual({ list: 2, counts: 2 }));
    await settle(app);
    expect(reads(server)).toEqual({ list: 2, counts: 2 });
  });

  it('a read made on another device (notification / item / read) refetches both', async () => {
    const { app, server, backend } = await start({ settings: WITH_SOCKET });
    const socket = await connect(app);

    backend.rows[1].read_at = minutesBefore(0);
    socket.emit([fakeNotice('notification', 'item', 2, 'read', 3002)]);

    await waitFor(() => expect(screen.queryByTestId('notification-dot-2', { includeHiddenElements: true })).toBeNull());
    expect(reads(server)).toEqual({ list: 2, counts: 2 });
  });

  it('a module that names the counts key in its onNotice refetches the counts and not the list', async () => {
    const { app, server } = await start({ settings: WITH_SOCKET });
    const socket = await connect(app);

    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'created', 3003)]);

    await waitFor(() => expect(reads(server)).toEqual({ list: 1, counts: 2 }));
    await settle(app);
    expect(reads(server)).toEqual({ list: 1, counts: 2 });
  });

  it('with no socket, the pulse reports a new notification version when the app comes back to the foreground, and both refetch', async () => {
    const { app, server, backend } = await start({ settings: PULSE_ONLY });

    backend.rows.unshift(row({ id: 3, title: 'Found by the pulse', created_at: minutesBefore(0) }));
    server.setVersion('notification', 5);
    await act(async () => {
      app.appState.set('background');
    });
    await act(async () => {
      app.appState.set('active');
    });

    expect(await screen.findByText('Found by the pulse')).toBeTruthy();
    await waitFor(() => expect(reads(server)).toEqual({ list: 2, counts: 2 }));
  });
});

describe('the pulse on a timer (fake clock)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('a tick that reports nothing new re-reads the counts and not the list, and a tick that reports a new notification version refetches both', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const { app, server, backend } = await start({ settings: { realtime: { versions: true, socket: false, poll_seconds: 5, ...RELAY } } });

    // Ticks (every 4 to 6 seconds while the socket is down) that carry no new version leave the list alone, and every one of them has
    // the counts read again: the shell marks them stale with each pulse answer.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(13_000);
    });
    await app.flush();
    expect(server.requests('GET /sync/pulse').length).toBeGreaterThanOrEqual(2);
    const quiet = reads(server);
    expect(quiet.list).toBe(1);
    expect(quiet.counts).toBeGreaterThanOrEqual(2);
    // No more than the first read plus one per pulse answer: a runaway re-read loop would pass a lower bound alone.
    expect(quiet.counts).toBeLessThanOrEqual(1 + server.requests('GET /sync/pulse').length);

    backend.rows.unshift(row({ id: 3, title: 'Found on a tick', created_at: minutesBefore(0) }));
    server.setVersion('notification', 9);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(13_000);
    });
    await app.flush();

    expect(await screen.findByText('Found on a tick')).toBeTruthy();
    const fresh = reads(server);
    expect(fresh.list).toBe(2);
    expect(fresh.counts).toBeGreaterThan(quiet.counts);
    expect(fresh.counts).toBeLessThanOrEqual(1 + server.requests('GET /sync/pulse').length);
  });
});
