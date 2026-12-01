/**
 * How Home stays fresh until Wave B's exit-pass hooks send notices (wave A plan 3.1, "Freshness until Wave B"):
 *
 *   - the summary query and the Inbox counts query are stale after 30 s and refetch when the Home tab gains focus and when
 *     the app returns to the foreground, and only when they are stale;
 *   - when a counts answer differs from the matching "Needs you" row the summary is refetched, once for each disagreement;
 *   - Home is NOT refetched on every pulse tick, and a notice for ['home', 'summary'] refetches it.
 *
 * ("Marked stale by every pulse answer" is the shell's hook, task A-APP-90, and is tested there.)
 */
import React from 'react';
import { act, configure, screen, waitFor } from '@testing-library/react-native';
import { focusManager } from '@tanstack/react-query';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import { createFakeServer, fakeNotice, fakeSocket, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import homeManifest from '../module';
import { HomeScreen } from '../screens/HomeScreen';

import admin from './fixtures/home-admin.json';

// Jest hoists this above the imports: the app's realtime manager gets the fake relay client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 8000 });

type Loose = Record<string, any>;
const clone = (value: unknown): Loose => JSON.parse(JSON.stringify(value)) as Loose;

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };
const PULSE_EVERY_5_S = { realtime: { versions: true, socket: false, poll_seconds: 5, ...RELAY } };

const COUNTS_14 = { counts: { 'exit_pass.pending': 14, 'wifi.device_requests': 3 }, badge: 17, rows: [] };

const SUMMARY_KEY = ['home', 'summary'];
const COUNTS_KEY = ['notification', 'counts'];

const others = ['wifi', 'employee', 'task', 'city_ledger', 'ta_mentions', 'my_room', 'service_charge', 'feed', 'hk', 'freedom_menu', 'buggy'];

/** The modules installed: Home itself, and an exit-pass module that names Home's keys the way the plan asks of every module. */
// Nothing is written to disk in these tests: a delayed write of one test's cache must not reach the next test.
const manifests = () => [
  { ...homeManifest, persist: false },
  fakeManifest('notification', { persist: false }),
  fakeManifest('exit_pass', { onNotice: () => [['exit_pass', 'list'], ['home', 'summary'], ['notification', 'counts']] }),
  ...others.map((id) => fakeManifest(id)),
];

const reads = (server: FakeServer) => ({
  home: server.requests('GET /home').length,
  counts: server.requests('GET /inbox/counts').length,
});

interface Started {
  app: ScreenHarness;
  server: FakeServer;
}

async function start(
  options: { server?: FakeServer; settings?: Record<string, unknown>; navigation?: unknown } = {},
): Promise<Started> {
  const server = options.server ?? createFakeServer();
  if (options.server === undefined) {
    server.get('/home', ok(admin));
    server.get('/inbox/counts', ok(COUNTS_14));
  }
  const ui = (
    <ThemeProvider reduceMotion>
      <HomeScreen />
    </ThemeProvider>
  );
  // A tab of a navigator knows when it is focused; without one the screen counts as focused.
  const app = await renderWithApp(
    options.navigation ? <NavigationContext.Provider value={options.navigation as never}>{ui}</NavigationContext.Provider> : ui,
    {
      session: 'admin',
      server,
      manifests: manifests(),
      settings: options.settings as never,
      noJitter: true,
    },
  );
  await screen.findByText('14 exit passes waiting');
  await waitFor(() => expect(reads(server)).toEqual({ home: 1, counts: 1 }));
  return { app, server };
}

/** Lets the app and the network settle, so that "nothing more happened" is a fair thing to check. */
async function settle(app: ScreenHarness, ms = 120) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

/** Makes both answers 31 seconds old, the way half a minute of waiting would. */
function age(app: ScreenHarness) {
  for (const key of [SUMMARY_KEY, COUNTS_KEY]) {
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

beforeEach(() => {
  resetNetMonitor();
});
afterEach(() => {
  focusManager.setFocused(undefined);
});

describe('the two reads', () => {
  it('asks once for the summary and once for the counts, and the counts live under the Inbox key', async () => {
    const { app, server } = await start();

    expect(reads(server)).toEqual({ home: 1, counts: 1 });
    expect(app.client.getQueryState(COUNTS_KEY)?.status).toBe('success');
    expect(app.client.getQueryState(SUMMARY_KEY)?.status).toBe('success');
  });

  it('keeps the counts answer exactly as the server sent it, whole rows and all, for the Inbox screen that shares the entry', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin));
    const answer = {
      counts: { 'exit_pass.pending': 14 },
      badge: 14,
      rows: [{ key: 'exit_pass.pending', title: '14 waiting', subtitle: null, icon: 'exit', module: 'exit_pass', route: '/m/exit_pass/pending', count: 14 }],
    };
    server.get('/inbox/counts', ok(answer));
    const { app } = await start({ server });

    expect((app.client.getQueryData(COUNTS_KEY) as { data: unknown }).data).toEqual(answer);
  });
});

describe('back from the background', () => {
  it('refetches both reads when they are more than 30 seconds old', async () => {
    const { app, server } = await start();
    age(app);

    await backFromBackground();

    await waitFor(() => expect(reads(server)).toEqual({ home: 2, counts: 2 }));
  });

  it('leaves them alone while they are fresh', async () => {
    const { app, server } = await start();

    await backFromBackground();
    await settle(app);

    expect(reads(server)).toEqual({ home: 1, counts: 1 });
  });
});

describe('the Home tab gaining focus', () => {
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
  it('refetches both reads when they are more than 30 seconds old', async () => {
    const tab = fakeNavigation();
    const { app, server } = await start({ navigation: tab.navigation });
    await tab.set(false);
    age(app);

    await tab.set(true);

    await waitFor(() => expect(reads(server)).toEqual({ home: 2, counts: 2 }));
  });

  it('does not refetch fresh reads, and does not refetch while the tab is away', async () => {
    const tab = fakeNavigation();
    const { app, server } = await start({ navigation: tab.navigation });

    await tab.set(false);
    age(app);
    await settle(app);
    expect(reads(server)).toEqual({ home: 1, counts: 1 });

    await tab.set(true);
    await waitFor(() => expect(reads(server)).toEqual({ home: 2, counts: 2 }));

    // Fresh again: leaving and coming back costs nothing.
    await tab.set(false);
    await tab.set(true);
    await settle(app);
    expect(reads(server)).toEqual({ home: 2, counts: 2 });
  });

  it('does not poll: a screen that stays focused is not refetched when its answer turns 30 seconds old', async () => {
    const { app, server } = await start();
    age(app);
    await settle(app, 300);

    expect(reads(server)).toEqual({ home: 1, counts: 1 });
  });
});

describe('the counts and the "Needs you" rows disagree', () => {
  it('refetches the summary when a count differs from its row, and shows the new number', async () => {
    const server = createFakeServer();
    let rowCount = 14;
    server.get('/home', () => {
      const answer = clone(admin);
      answer.needs_you[0] = { ...answer.needs_you[0], count: rowCount, title: `${rowCount} exit passes waiting` };
      return ok(answer);
    });
    // The website approved one pass: the counts already say 13, the summary still says 14.
    server.get('/inbox/counts', () => {
      rowCount = 13;
      return ok({ counts: { 'exit_pass.pending': 13, 'wifi.device_requests': 3 }, badge: 16, rows: [] });
    });
    const app = await renderWithApp(
      <ThemeProvider reduceMotion>
        <HomeScreen />
      </ThemeProvider>,
      { session: 'admin', server, manifests: manifests(), noJitter: true },
    );

    expect(await screen.findByText('13 exit passes waiting')).toBeTruthy();
    expect(server.requests('GET /home')).toHaveLength(2);
    expect(app.me).toBeTruthy();
  });

  it('acts once for a disagreement it cannot clear: the same one never refetches again and again', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin)); // Always 14.
    server.get('/inbox/counts', ok({ counts: { 'exit_pass.pending': 13, 'wifi.device_requests': 3 }, badge: 16, rows: [] }));
    const app = await renderWithApp(
      <ThemeProvider reduceMotion>
        <HomeScreen />
      </ThemeProvider>,
      { session: 'admin', server, manifests: manifests(), noJitter: true },
    );
    await screen.findByText('14 exit passes waiting');
    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2));

    await settle(app, 400);

    expect(server.requests('GET /home')).toHaveLength(2);
    expect(server.requests('GET /inbox/counts')).toHaveLength(1);
  });

  it('refetches the summary when a later counts answer shows a new number', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin));
    server.get('/inbox/counts', ok(COUNTS_14));
    const { app } = await start({ server });

    server.get('/inbox/counts', ok({ counts: { 'exit_pass.pending': 15, 'wifi.device_requests': 3 }, badge: 18, rows: [] }));
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: COUNTS_KEY });
    });

    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2));
  });

  it('waits for a summary already on its way instead of asking for it twice, when the counts land first', async () => {
    const { app, server } = await start();
    age(app);

    // The website approved one pass. The counts answer at once; the summary is held until the test lets it go.
    let rowCount = 14;
    const held: (() => void)[] = [];
    server.get(
      '/home',
      () =>
        new Promise((resolve) => {
          held.push(() => {
            const answer = clone(admin);
            answer.needs_you[0] = { ...answer.needs_you[0], count: rowCount, title: `${rowCount} exit passes waiting` };
            resolve(ok(answer));
          });
        }),
    );
    server.get('/inbox/counts', () => {
      rowCount = 13;
      return ok({ counts: { 'exit_pass.pending': 13, 'wifi.device_requests': 3 }, badge: 16, rows: [] });
    });

    await backFromBackground();
    await waitFor(() => expect(reads(server)).toEqual({ home: 2, counts: 2 }));
    await waitFor(() => expect((app.client.getQueryData(COUNTS_KEY) as { data: { badge: number } }).data.badge).toBe(16));
    // The counts say 13 while the summary (still showing 14) is in flight: nothing more is asked for.
    await settle(app);
    expect(screen.getByText('14 exit passes waiting')).toBeTruthy();
    expect(reads(server)).toEqual({ home: 2, counts: 2 });

    await act(async () => {
      for (const release of held.splice(0)) release();
    });

    expect(await screen.findByText('13 exit passes waiting')).toBeTruthy();
    await settle(app);
    expect(reads(server)).toEqual({ home: 2, counts: 2 });
  });

  it('does not refetch when the counts agree with the rows', async () => {
    const { app, server } = await start();

    await act(async () => {
      await app.client.invalidateQueries({ queryKey: COUNTS_KEY });
    });
    await settle(app);

    expect(reads(server)).toEqual({ home: 1, counts: 2 });
  });
});

describe('notices', () => {
  it('a notice for ["home", "summary"] refetches the summary, and only the summary', async () => {
    const { app, server } = await start({ settings: WITH_SOCKET });
    const socket = fakeSocket(app.me?.user.id ?? 0);
    await waitFor(() => expect(socket.exists).toBe(true));
    await act(async () => {
      socket.connect();
    });
    await waitFor(() => expect(socket.live).toBe(true));

    socket.emit([fakeNotice('home', 'summary', null, 'updated', 3001)]);

    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2));
    await settle(app);
    expect(reads(server)).toEqual({ home: 2, counts: 1 });
  });

  it('a module that names Home\'s keys in its onNotice refetches the summary and the counts', async () => {
    const { app, server } = await start({ settings: WITH_SOCKET });
    const socket = fakeSocket(app.me?.user.id ?? 0);
    await waitFor(() => expect(socket.exists).toBe(true));
    await act(async () => {
      socket.connect();
    });
    await waitFor(() => expect(socket.live).toBe(true));

    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved', 3002)]);

    await waitFor(() => expect(reads(server)).toEqual({ home: 2, counts: 2 }));
  });
});

describe('the pulse', () => {
  it('does not refetch Home on its ticks, and refetches it once when the home version moves', async () => {
    const { app, server } = await start({ settings: PULSE_EVERY_5_S });

    // Three ticks of the pulse (every 4 to 6 seconds while the socket is down) do not refetch Home.
    // The Inbox counts follow the shell's pulse rule (A-APP-90): one read per answer, skipped when the
    // last read is under 2 s. That rule is locked in wiring.test.ts; this test only keeps Home still.
    await waitFor(() => expect(server.requests('GET /sync/pulse').length).toBeGreaterThanOrEqual(3), { timeout: 25_000 });
    await settle(app);
    const pulses = server.requests('GET /sync/pulse').length;
    const counts = server.requests('GET /inbox/counts').length;
    expect(server.requests('GET /home')).toHaveLength(1);
    expect(counts).toBeGreaterThanOrEqual(1);
    expect(counts).toBeLessThanOrEqual(1 + pulses);

    // A version above the last one seen is a notice for Home, and not for the counts.
    server.setVersion('home', 5);
    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2), { timeout: 25_000 });
    const extraPulses = server.requests('GET /sync/pulse').length - pulses;
    expect(server.requests('GET /inbox/counts').length).toBeLessThanOrEqual(counts + extraPulses);
    expect(server.requests('GET /home')).toHaveLength(2);
  }, 60_000);
});
