/**
 * The app test harness: the real providers of the shell, wired to a fake server and a fake network.
 *
 *   renderWithApp(ui, { session, caps, manifests })    one screen or component inside every provider, signed in
 *   renderApp({ url, session })                        the whole app: the real route files of src/app, with the real
 *                                                      boot gate, sign-in screens and tab navigator
 *
 * Both start from a clean slate (every module-level store of the app is reset first), create a `FakeServer` unless one
 * is passed, and put a fake network monitor under the outbox, the auth core and the offline banner. What is real: the
 * API client, the auth core, the query cache, the outbox (on an in-memory database), realtime, push registration and
 * the wipe hooks. What is fake: the network (`server`), connectivity (`net`), the secure store, SQLite and the native
 * modules (all mocked by `jest.setup.ts`).
 *
 * The harness cleans up by itself after every test of the file that imported it.
 */
import NetInfo from '@react-native-community/netinfo';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import {
  act,
  cleanup,
  configure,
  render,
  resetToDefaults,
  waitFor,
  type RenderResult,
} from '@testing-library/react-native';
import { router } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { store as routerStore } from 'expo-router/build/global-state/router-store';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import React, { type ReactElement, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { resetBridgeForTests } from '@/features/handoff/bridge';
import { resetHandoffForTests } from '@/features/handoff/useHandoff';
import { setNetMonitorForTests } from '@/features/shell/network';
import { RootNavigator } from '@/features/shell/NavigationGate';
import { AppProviders } from '@/features/shell/providers';
import { holdSplash, resetSplashForTests } from '@/features/shell/splash';
import { resetUpgradeForTests } from '@/features/shell/upgrade';
import { resetSettingsForTests } from '@/features/shell/useSettings';
import { resetSigninSwitchesForTests } from '@/features/signin/methods/settings';
import { apiEvents, configureApi, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import {
  acceptLogin,
  getSession,
  markHandoffRun,
  setSharedMode,
  useSessionStatus,
  type Me,
} from '@/lib/auth';
import { resetAuthForTests } from '@/lib/auth/session';
import { resetSharedForTests } from '@/lib/auth/shared';
import { getDeviceId } from '@/lib/device';
import { clearPendingLink } from '@/lib/links';
import { createRegistry, type ModuleManifest } from '@/lib/modules';
import * as installed from '@/lib/modules/installed';
import { createMemoryDb, getOutbox, setOutbox, type Db, type NetMonitor, type Outbox } from '@/lib/outbox';
import { resetPushHandlersForTests } from '@/lib/push/handlers';
import { resetPushStateForTests } from '@/lib/push/state';
import { FakePusher } from '@/lib/realtime/testing/fakes';
import { resetOverlays } from '@/ui/overlays/overlayStore';
import { resetToasts } from '@/ui/overlays/toast';

import * as messaging from '@react-native-firebase/messaging';

import { createFakeServer, type AppSettingsBody, type FakeServer } from './fakeServer';
import { meFixture, type RoleName } from './fixtures';
import { resetFakeNotices } from './notices';

// ---------------------------------------------------------------------------------------------------------
// The fake network
// ---------------------------------------------------------------------------------------------------------

/** What NetInfo would say to the app. `set(false)` is "no connection": the outbox waits and a logout is parked. */
export interface FakeNet {
  readonly monitor: NetMonitor;
  isOnline(): boolean;
  /** Changes the state and tells every listener (outbox, auth core, offline banner), like NetInfo does. */
  set(online: boolean): void;
}

export function createFakeNet(initiallyOnline = true): FakeNet {
  let online = initiallyOnline;
  const listeners = new Set<(online: boolean) => void>();
  return {
    monitor: {
      isOnline: () => online,
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    isOnline: () => online,
    set(next) {
      if (next === online) return;
      online = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

/** The phone's foreground state, as `AppState` would report it. */
export interface FakeAppState {
  readonly current: string;
  /**
   * Changes the state and tells every listener of the app (realtime, auth lock, push, settings), like the system does.
   * `set('background')` then `set('active')` is "the person left the app and came back": it makes the realtime manager
   * run one pulse at once.
   */
  set(state: 'active' | 'inactive' | 'background'): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------------
// Clean slate
// ---------------------------------------------------------------------------------------------------------

/**
 * Puts every module-level store of the app back to a fresh launch: API config and events, the session, the shared-device
 * flag, the settings, the update flag, the splash, the push state, the hand-off, the module registry, the pending link,
 * the outbox, the open sheets and toasts, the fake socket and the notice counter. The secure store and AsyncStorage are emptied after every test by
 * `jest.setup.ts`. `renderWithApp` and `renderApp` call this first; call it yourself only when you build the app by hand.
 */
export function resetAppState(): void {
  apiEvents.clear();
  resetApiConfig();
  resetAuthForTests();
  resetSharedForTests();
  resetSettingsForTests();
  resetUpgradeForTests();
  resetSplashForTests();
  resetSigninSwitchesForTests();
  resetPushStateForTests();
  resetPushHandlersForTests();
  resetHandoffForTests();
  resetBridgeForTests();
  installed.resetRegistryForTests();
  clearPendingLink();
  setNetMonitorForTests(null);
  setOutbox(null);
  FakePusher.reset();
  resetFakeNotices();
  resetOverlays();
  resetToasts();
  onlineManager.setOnline(true);
}

// ---------------------------------------------------------------------------------------------------------
// Options and result
// ---------------------------------------------------------------------------------------------------------

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export interface AppOptions {
  /**
   * Who is signed in when the screen shows: a fixture role, a `Me` of your own, or `null` for a signed-out phone.
   * Default `'employee'`. The person signs in through the fake server, so `/me`, the token and the capabilities are real.
   */
  session?: RoleName | Me | null;
  /** Replaces the capability list of the signed-in person. Default: the sample list of the role. */
  caps?: readonly string[];
  /** The modules installed for this render (a registry of exactly these). Default: the app's own installed modules. */
  manifests?: readonly ModuleManifest[];
  /** The server to talk to. Default: a new `createFakeServer()`. */
  server?: FakeServer;
  /** Changes to `GET /settings/app` (for example `{ mode: 'web' }` or `{ realtime: { versions: true } }`). */
  settings?: DeepPartial<AppSettingsBody>;
  /** Start with the phone switched to shared-device mode (the gate phone). */
  shared?: boolean;
  /** Start without a connection: NetInfo says offline and the server is unreachable. Default false. */
  offline?: boolean;
  /**
   * The launch hand-off from the old wrapper app is marked as already done, so a signed-out start goes straight to the
   * sign-in screen. Pass `false` to let it run (it then needs the web view; most tests do not want that).
   */
  handoffDone?: boolean;
  /** A query client of your own. Default: the app's rules without retries or garbage-collection timers. */
  client?: QueryClient;
  /** The outbox database. Default: in memory. */
  outboxDb?: Db;
  /**
   * `Math.random` answers 0 for this test, so the random waits of the app collapse to their minimum: the realtime spread
   * window (up to 3 s, up to 30 s for a shared scope) becomes instant. Turn it on for a realtime test. Default false.
   */
  noJitter?: boolean;
}

export interface RouterSpies {
  push: jest.SpyInstance;
  replace: jest.SpyInstance;
  navigate: jest.SpyInstance;
  back: jest.SpyInstance;
  dismissAll: jest.SpyInstance;
}

export interface AppHarness extends RenderResult {
  server: FakeServer;
  client: QueryClient;
  net: FakeNet;
  /** The phone's foreground state: `await app.appState.set('background')`, then `'active'`. */
  appState: FakeAppState;
  /** The signed-in person as the harness seeded them, or null (signed out, or signed in later by `signInAs`). */
  me: Me | null;
  /** The bearer the harness signed in with, or null. */
  token: string | null;
  /** The shell's outbox (set by `ShellEffects` once it has mounted). */
  outbox(): Outbox;
  /**
   * Switches the phone's connection: NetInfo and the fake server together. Going back online tells every listener, so
   * the outbox flushes and parked logouts are sent.
   */
  setOnline(online: boolean): Promise<void>;
  /** Signs another person in (a fixture role or a `Me`) through the fake server, as the sign-in screen would. Answers their token. */
  signInAs(who: RoleName | Me): Promise<string>;
  /** Lets pending promises settle (no timers are advanced). */
  flush(): Promise<void>;
}

export interface ScreenHarness extends AppHarness {
  /** `router.push` and friends of expo-router, replaced by spies for this test. `null` when expo-router is mocked wholesale. */
  router: RouterSpies | null;
}

export interface RoutedHarness extends AppHarness {
  /** The current route as expo-router reports it: `/sign-in`, `/home`. Group names are not part of it. */
  pathname(): string;
  /** The segments of the current route, groups included: `['(auth)', 'sign-in']`. */
  segments(): string[];
}

// ---------------------------------------------------------------------------------------------------------
// Shared set-up
// ---------------------------------------------------------------------------------------------------------

const cleanups: (() => void | Promise<void>)[] = [];

function onCleanup(task: () => void | Promise<void>): void {
  cleanups.push(task);
}

// Registered when a test file imports the harness (at the top of that file), so it runs after every test of the file.
afterEach(async () => {
  // Unmount first, so that effects stop before the stores are reset.
  await cleanup();
  for (const task of cleanups.splice(0).reverse()) await task();
  resetToDefaults();
  resetAppState();
});

/** The app's own query rules (30 s stale time) without retries and without garbage-collection timers. */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, staleTime: 30_000 },
      mutations: { retry: false },
    },
  });
}

function seedMe(session: AppOptions['session'], caps: AppOptions['caps']): Me | null {
  if (session === null) return null;
  const base = typeof session === 'object' ? session : meFixture(session ?? 'employee');
  return caps === undefined ? base : { ...base, capabilities: [...new Set(caps)].sort() };
}

interface Prepared {
  server: FakeServer;
  client: QueryClient;
  net: FakeNet;
  appState: FakeAppState;
  db: Db;
  me: Me | null;
}

/** Replaces the implementation of a jest mock function for this test; the original comes back after the test. */
function stub(fn: unknown, implementation: (...args: any[]) => unknown): void {
  const mock = fn as jest.Mock;
  const original = mock.getMockImplementation();
  mock.mockImplementation(implementation);
  onCleanup(() => {
    if (original) mock.mockImplementation(original);
    else mock.mockReset();
  });
}

/**
 * React Native's jest preset gives `AppState` a `currentState` that is a function and an `addEventListener` that never
 * calls anyone, so the realtime manager would never think the app is in the foreground. The harness makes it a phone that
 * is active, and lets a test move it.
 */
function installAppState(): FakeAppState {
  const listeners = new Set<(state: string) => void>();
  const target = AppState as unknown as { currentState: unknown };
  const originalState = target.currentState;
  let current = 'active';
  target.currentState = current;
  onCleanup(() => {
    target.currentState = originalState;
  });
  stub(AppState.addEventListener, (type: string, listener: (state: string) => void) => {
    if (type === 'change') listeners.add(listener);
    return { remove: () => void listeners.delete(listener) };
  });
  return {
    get current() {
      return current;
    },
    async set(next) {
      if (next === current) return;
      current = next;
      target.currentState = next;
      await act(async () => {
        for (const listener of [...listeners]) listener(next);
      });
    },
  };
}

/**
 * The app's stores (session, settings, outbox) change when a promise settles, between two awaits of the test, so React
 * would print "not wrapped in act(...)" for nearly every flow. Those lines say nothing about the code under test: the
 * harness drops them and passes every other console error through.
 */
function quietActWarnings(): void {
  const original = console.error;
  const spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('not wrapped in act(')) return;
    original(...args);
  });
  onCleanup(() => spy.mockRestore());
}

/** The realtime manager listens to NetInfo itself (the shell's other parts use the shared monitor): give it the fake network too. */
function installNetInfo(net: FakeNet): void {
  stub(NetInfo.addEventListener, (listener: (state: { isConnected: boolean; isInternetReachable: boolean }) => void) =>
    net.monitor.subscribe((online) => listener({ isConnected: online, isInternetReachable: online })),
  );
  stub(NetInfo.fetch, async () => ({ type: net.isOnline() ? 'wifi' : 'none', isConnected: net.isOnline(), isInternetReachable: net.isOnline() }));
}

async function prepare(options: AppOptions): Promise<Prepared> {
  resetAppState();
  // The first render of the whole app transforms a lot of native code; a slow machine needs more than the default 1 s.
  configure({ asyncUtilTimeout: 8000 });

  const server = options.server ?? createFakeServer();
  if (options.settings) server.setSettings(options.settings);
  const me = seedMe(options.session, options.caps);
  if (me) {
    // A person the test already set up on this server (forced step, PIN, password, deactivated) keeps that state:
    // only their Me (and so their capabilities) is replaced. Somebody new is added.
    const existing = server.users.get(me.user.staff_id.trim().toUpperCase());
    if (existing) existing.me = me;
    else server.addUser(me);
  }

  const net = createFakeNet(options.offline !== true);
  if (options.offline === true) server.setOnline(false);
  setNetMonitorForTests(net.monitor);
  onlineManager.setOnline(options.offline !== true);
  installNetInfo(net);
  quietActWarnings();
  const appState = installAppState();
  if (options.noJitter === true) {
    const spy = jest.spyOn(Math, 'random').mockReturnValue(0);
    onCleanup(() => spy.mockRestore());
  }

  // On iOS the push registration waits up to 10 s for an APNs token before it asks Firebase for the FCM one. The global
  // Firebase mock has none, so give it one: a registration then takes a moment instead of the whole wait.
  if (jest.isMockFunction(messaging.getAPNSToken)) stub(messaging.getAPNSToken, async () => 'test-apns-token');

  // The shell configures the rest (base URL, build facts, token and device id) and keeps a fetch that is already there.
  configureApi({ fetch: server.fetch as FetchLike, random: () => 0 });

  if (options.manifests) {
    const registry = createRegistry(options.manifests);
    const spy = jest.spyOn(installed, 'getRegistry').mockReturnValue(registry);
    onCleanup(() => spy.mockRestore());
  }
  if (options.shared) await setSharedMode(true);
  if (options.handoffDone !== false) await markHandoffRun();

  return { server, client: options.client ?? createTestQueryClient(), net, appState, db: options.outboxDb ?? createMemoryDb(), me };
}

/** Renders nothing until the session is open (or, for a signed-out test, until the boot has ended). */
function SessionGate({ signedOut, children }: { signedOut: boolean; children: ReactNode }) {
  const status = useSessionStatus();
  const ready = signedOut ? status !== 'booting' : status !== 'booting' && status !== 'signedOut';
  return ready ? <>{children}</> : null;
}

async function waitForBoot(): Promise<void> {
  await waitFor(() => expect(getSession().status).not.toBe('booting'));
}

async function signIn(server: FakeServer, who: RoleName | Me): Promise<string> {
  const me = typeof who === 'string' ? meFixture(who) : who;
  if (!server.users.has(me.user.staff_id.toUpperCase())) server.addUser(me);
  const token = server.issueToken(me.user.staff_id, { deviceId: await getDeviceId() });
  await act(async () => {
    await acceptLogin(server.loginPayload(token), 'password');
  });
  return token;
}

/** Like `Object.assign`, but a getter stays a getter (`app.token` must follow a later `signInAs`). */
function attach<T extends object, E extends object>(target: T, extra: E): T & E {
  Object.defineProperties(target, Object.getOwnPropertyDescriptors(extra));
  return target as T & E;
}

function extras(prepared: Prepared, token: { value: string | null }): Omit<AppHarness, keyof RenderResult> {
  const { server, client, net, appState, me } = prepared;
  return {
    server,
    client,
    net,
    appState,
    me,
    get token() {
      return token.value;
    },
    outbox() {
      const outbox = getOutbox();
      if (!outbox) throw new Error('harness: the shell has not created the outbox yet');
      return outbox;
    },
    async setOnline(online) {
      net.set(online);
      server.setOnline(online);
      onlineManager.setOnline(online);
      await act(async () => {
        await Promise.resolve();
      });
    },
    async signInAs(who) {
      token.value = await signIn(server, who);
      return token.value;
    },
    async flush() {
      await act(async () => {
        for (let i = 0; i < 20; i += 1) await Promise.resolve();
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// renderWithApp
// ---------------------------------------------------------------------------------------------------------

function spyOnRouter(): RouterSpies | null {
  if (!router || typeof router.push !== 'function') return null;
  const spies = {
    push: jest.spyOn(router, 'push').mockImplementation(() => undefined),
    replace: jest.spyOn(router, 'replace').mockImplementation(() => undefined),
    navigate: jest.spyOn(router, 'navigate').mockImplementation(() => undefined),
    back: jest.spyOn(router, 'back').mockImplementation(() => undefined),
    dismissAll: jest.spyOn(router, 'dismissAll').mockImplementation(() => undefined),
  };
  onCleanup(() => Object.values(spies).forEach((spy) => spy.mockRestore()));
  return spies;
}

/**
 * Renders `ui` inside every provider of the app (theme, query cache, auth, capabilities, sheets and toasts, and the shell's
 * effects: outbox, push, realtime, settings) with a fake server underneath, and answers once the person is signed in and
 * `ui` is on screen.
 *
 *     const server = createFakeServer();
 *     server.get('/exit-passes', page([...]));              // routes a screen reads on mount go in BEFORE the render
 *     const app = await renderWithApp(<ExitPassList />, { server, session: 'hod', caps: ['exit_pass.access'] });
 *
 * A screen that loads on mount asks for its data while the render is still settling, so its routes must exist by then:
 * create the server first and pass it in. Routes for what happens later (a button press) can be added to `app.server`.
 * `app.router.push` and friends are spies for navigation.
 */
export async function renderWithApp(ui: ReactElement, options: AppOptions = {}): Promise<ScreenHarness> {
  const prepared = await prepare(options);
  const routerSpies = spyOnRouter();
  const signedOut = options.session === null;

  const view = await render(
    <AppProviders client={prepared.client} outboxDb={prepared.db}>
      <SessionGate signedOut={signedOut}>{ui}</SessionGate>
    </AppProviders>,
  );
  const token = { value: null as string | null };
  await waitForBoot();
  if (prepared.me) token.value = await signIn(prepared.server, prepared.me);
  await waitFor(() => expect(getSession().status).not.toBe(signedOut ? 'booting' : 'signedOut'));
  const harness = attach(attach(view, extras(prepared, token)), { router: routerSpies });
  await harness.flush();
  return harness as ScreenHarness;
}

// ---------------------------------------------------------------------------------------------------------
// renderApp
// ---------------------------------------------------------------------------------------------------------

export interface RenderAppOptions extends AppOptions {
  /** Where the app opens. Default `/`, which the boot gate turns into the sign-in screen, the tabs or whatever fits. */
  url?: string;
}

/**
 * Renders the whole app from the real route files of `src/app` (expo-router's own router, the shell's boot gate and
 * navigator, the sign-in screens, the tab layout). It answers as soon as the first screen has been decided: the sign-in
 * screen for a signed-out phone, or the home tab when `session` is given. Use `findBy...` for what comes next.
 *
 * `session` defaults to `null` here (a cold start with nobody signed in); pass a role to start signed in.
 */
export async function renderApp(options: RenderAppOptions = {}): Promise<RoutedHarness> {
  const prepared = await prepare({ ...options, session: options.session ?? null });
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  layoutProps.client = prepared.client;
  layoutProps.db = prepared.db;
  const view = await render(<ExpoRoot context={appRoutes()} location={options.url ?? '/'} />);
  const token = { value: null as string | null };
  await waitForBoot();
  if (prepared.me) token.value = await signIn(prepared.server, prepared.me);
  const harness = attach(attach(view, extras(prepared, token)), {
    pathname: () => routerStore.getRouteInfo().pathname,
    segments: () => [...routerStore.getRouteInfo().segments],
  });
  await harness.flush();
  return harness as RoutedHarness;
}

// What the harness layout reads when it renders. Set just before the app is rendered.
const layoutProps: { client: QueryClient | null; db: Db | null } = { client: null, db: null };

/**
 * Stands in for `src/app/_layout.tsx`, which is two lines: the shell's providers around the shell's navigator. The only
 * difference is that the harness hands its own query client (so a test can look into the cache) and its in-memory outbox
 * database to the providers. Every other route file is the real one.
 */
function HarnessLayout() {
  holdSplash();
  return (
    <AppProviders client={layoutProps.client ?? undefined} outboxDb={layoutProps.db ?? undefined}>
      <RootNavigator />
    </AppProviders>
  );
}

let routeContext: ReturnType<typeof getMockContext> | null = null;

/** Files of `src/app` that the bundler keeps out of the route list and that must not become routes in a test either. */
const NOT_A_ROUTE = /(^|\/)\+(native-intent|html|middleware)(\.[tj]sx?)?$|\+api(\.[tj]sx?)?$/;

function appRoutes(): ReturnType<typeof getMockContext> {
  if (routeContext) return routeContext;
  const base = getMockContext({ appDir: './src/app', overrides: { _layout: HarnessLayout } });
  routeContext = Object.assign((id: string) => base(id), {
    keys: () => base.keys().filter((key) => !NOT_A_ROUTE.test(key)),
    resolve: base.resolve,
    id: base.id,
  });
  return routeContext;
}
