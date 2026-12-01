/**
 * Wave A, flows that cross modules, through the whole app (A-APP-90 acceptance 4): the real shell, the real six modules, the
 * real realtime manager, outbox and wipe hooks. Only the network (the fake server), the relay (the fake socket), the phone's
 * connection and foreground state, and the native modules are fake.
 *
 *   a push tap for a feed post opens /m/feed/post/<id>; a push with no screen shows the Inbox with that row highlighted
 *   one WiFi notice refreshes the WiFi screen, Home's "Needs you" row and the Inbox badge with one request each
 *   signing out with an entry still in the outbox asks first (Stay keeps everything, Sign out anyway ends the session)
 *   End shift in shared-device mode leaves no WiFi code in the secure store, no cached profile and no outbox entry
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { store as routerStore } from 'expo-router/build/global-state/router-store';

import { getSession } from '@/lib/auth';
import { PERSIST_KEY } from '@/lib/query';
import { secure, stored } from '@/lib/storage';
import feed from '@/modules/feed/module';
import freedomMenu from '@/modules/freedom_menu/module';
import home from '@/modules/home/module';
import { installFeedRoutes, post } from '@/modules/feed/testing/fixtures';
import notification from '@/modules/notification/module';
import { installNotifications, row } from '@/modules/notification/testing/server';
import profile from '@/modules/profile/module';
import { installProfileRoutes } from '@/modules/profile/components/portal.testing';
import wifi from '@/modules/wifi/module';
import { installWifiRoutes } from '@/modules/wifi/testing/portal';
import { createFakeServer, fakeNotice, fakeSocket, meFixture, ok, page, renderApp, type FakeServer, type RoutedHarness } from '@/testing';

import homeAdmin from '@/modules/home/__tests__/fixtures/home-admin.json';
import homeEmployee from '@/modules/home/__tests__/fixtures/home-employee.json';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 8000 });

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };

/** What the server grants, for the six modules, to an ordinary person. */
const CAPS = [
  'home.access',
  'home.quick_actions',
  'feed.access',
  'feed.react',
  'notification.access',
  'profile.access',
  'profile.edit',
  'me.access',
  'me.pin',
  'me.biometric',
  'wifi.access',
  'wifi.menu',
  'freedom_menu.access',
  'freedom_menu.menu',
];
const manifests = () => [home, feed, notification, profile, wifi, freedomMenu].map((manifest) => ({ ...manifest, persist: false }));

/** The WiFi screen is pushed over the tabs, so the tabs are hidden from accessibility: the queries below read them anyway. */
const HIDDEN = { includeHiddenElements: true } as const;
const inboxTabLabel = () => screen.getByTestId('tab-inbox', HIDDEN).props.accessibilityLabel;

const goTo = (path: string) =>
  act(async () => {
    router.navigate(path as never);
  });

const pushTo = (path: string) =>
  act(async () => {
    router.push(path as never);
  });

/** The keys of every query that still holds an answer. Screens that are still mounted leave empty, disabled queries behind: those hold nothing. */
const cachedAnswers = (app: RoutedHarness) =>
  app.client
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.data !== undefined)
    .map((query) => query.queryKey);

async function settle(app: RoutedHarness, ms = 80) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

async function goLive(app: RoutedHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

/** A tap on a push notification, as expo-notifications reports it: the listener the shell installed is called. */
async function tapPush(data: Record<string, unknown>, identifier = 'push-1') {
  const listeners = (Notifications.addNotificationResponseReceivedListener as jest.Mock).mock.calls;
  expect(listeners.length).toBeGreaterThan(0);
  const listener = listeners[listeners.length - 1][0] as (response: unknown) => void;
  await act(async () => {
    listener({
      actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
      notification: { date: 1, request: { identifier, content: { data }, trigger: null } },
    });
  });
}

/** The server of an ordinary person's phone: Home, Feed, Inbox, Profile and WiFi answer. */
function ordinaryPortal(options: { posts?: number } = {}) {
  const server = createFakeServer();
  server.get('/home', ok(homeEmployee));
  const feedPortal = installFeedRoutes(server, { items: Array.from({ length: options.posts ?? 6 }, (_, index) => post(index + 1)) });
  const backend = installNotifications(server, [row({ id: 31 }), row({ id: 32 }), row({ id: 33 })]);
  const profilePortal = installProfileRoutes(server);
  const wifiPortal = installWifiRoutes(server);
  return { server, feedPortal, backend, profilePortal, wifiPortal };
}

// ---------------------------------------------------------------------------------------------------------
// A push tap
// ---------------------------------------------------------------------------------------------------------

describe('a push tap', () => {
  it('for a feed post opens /m/feed/post/<id> and shows that post', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests() });
    await screen.findByTestId('tabs-layout');
    await screen.findByTestId('home-screen');

    await tapPush({ route: '/m/feed/post/5', url: '/home', notification_id: '31' });

    await waitFor(() => expect(app.pathname()).toBe('/m/feed/post/5'));
    expect(await screen.findByTestId('feed-post-screen')).toBeTruthy();
    expect(await screen.findByText('Text of test post 05.')).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /feed/posts/:id')).toHaveLength(1));
    expect(server.requests('GET /feed/posts/:id')[0].path).toBe('/feed/posts/5');
  });

  it('for a feed post without the server extras (the web path /home) opens the Home tab, as the website did', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests() });
    await screen.findByTestId('home-screen');
    await goTo('/feed');
    await screen.findByTestId('feed-screen');

    await tapPush({ url: '/home', notification_id: '31' });

    await waitFor(() => expect(app.pathname()).toBe('/home'));
    expect(await screen.findByTestId('home-screen')).toBeTruthy();
  });

  it('with no screen to open (an unknown type) shows the Inbox with that notification highlighted', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests() });
    await screen.findByTestId('home-screen');

    await tapPush({ url: '/something-the-app-does-not-know', notification_id: '32' });

    await waitFor(() => expect(app.pathname()).toBe('/inbox'));
    expect(routerStore.getRouteInfo().params.highlight).toBe('32');
    expect(await screen.findByTestId('notification-row-32')).toBeTruthy();
    expect(await screen.findByTestId('notification-swipe-row-32-highlight')).toBeTruthy();
    expect(screen.queryByTestId('notification-swipe-row-31-highlight')).toBeNull();
  });

  it('for a post screen the person may not open (no feed.access) falls back to the web path of the push, and opens no post', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({
      session: 'employee',
      caps: CAPS.filter((cap) => cap !== 'feed.access'),
      server,
      manifests: manifests(),
    });
    await screen.findByTestId('home-screen');
    await goTo('/me');
    await screen.findByTestId('me-screen');

    // The route is refused, the push's web path (/home) is allowed: the person lands where the website would have sent them.
    await tapPush({ route: '/m/feed/post/5', url: '/home', notification_id: '33' });

    await waitFor(() => expect(app.pathname()).toBe('/home'));
    expect(server.requests('GET /feed/posts/:id')).toHaveLength(0);
  });

  it('for a post screen the person may not open, with no web path either, shows the Inbox with the row highlighted', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({
      session: 'employee',
      caps: CAPS.filter((cap) => cap !== 'feed.access'),
      server,
      manifests: manifests(),
    });
    await screen.findByTestId('home-screen');

    await tapPush({ route: '/m/feed/post/5', notification_id: '33' });

    await waitFor(() => expect(app.pathname()).toBe('/inbox'));
    expect(await screen.findByTestId('notification-swipe-row-33-highlight')).toBeTruthy();
    expect(server.requests('GET /feed/posts/:id')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------
// A WiFi notice
// ---------------------------------------------------------------------------------------------------------

describe('a WiFi notice', () => {
  const PENDING_ROW = 'wifi.device_requests';

  /** An admin's phone: Home shows a "WiFi device requests" row, the Inbox counts hold the same number, the WiFi screen is open. */
  function adminPortal() {
    const state = { pending: 3 };
    const server = createFakeServer();
    server.get('/home', () => {
      const answer = JSON.parse(JSON.stringify(homeAdmin)) as typeof homeAdmin;
      const found = answer.needs_you.find((entry) => entry.key === PENDING_ROW);
      if (found) {
        found.count = state.pending;
        found.title = `${state.pending} WiFi device requests`;
      }
      return ok(answer);
    });
    installFeedRoutes(server, { items: [post(1)] });
    installNotifications(server, [row({ id: 31 })]);
    installProfileRoutes(server);
    installWifiRoutes(server, { isApprover: true });
    server.get('/wifi/device-requests', () => page([]));
    // The counts the server holds: three unread, fourteen exit passes, and as many WiFi requests as are pending.
    server.get('/inbox/counts', () =>
      ok({
        counts: { 'notification.unread': 1, 'exit_pass.pending': 14, [PENDING_ROW]: state.pending },
        badge: 1 + 14 + state.pending,
        rows: [],
      }),
    );
    return { server, state };
  }

  const reads = (server: FakeServer) => ({
    wifi: server.requests('GET /wifi').length,
    home: server.requests('GET /home').length,
    counts: server.requests('GET /inbox/counts').length,
    requests: server.requests('GET /wifi/device-requests').length,
  });

  it('refreshes the WiFi screen, the Home "Needs you" row and the Inbox badge, with one request each', async () => {
    const { server, state } = adminPortal();
    const app = await renderApp({
      session: 'admin',
      caps: [...CAPS, 'wifi.admin', 'home.view_as'],
      server,
      manifests: manifests(),
      settings: WITH_SOCKET,
    });
    await screen.findByTestId('tabs-layout');
    expect(await screen.findByText('3 WiFi device requests')).toBeTruthy();
    await waitFor(() => expect(inboxTabLabel()).toBe('Inbox, 18 new'));

    await pushTo('/m/wifi');
    expect(await screen.findByTestId('wifi-screen')).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /wifi')).toHaveLength(1));
    // An approver's screen also loads the list of pending requests, after its own state has answered.
    await waitFor(() => expect(server.requests('GET /wifi/device-requests')).toHaveLength(1));
    const socket = await goLive(app);
    await settle(app);
    const before = reads(server);

    // A fourth request arrives: the server's numbers change, the relay says "wifi device_request created".
    state.pending = 4;
    socket.emit([fakeNotice('wifi', 'device_request', 77, 'created')]);

    await waitFor(() => expect(inboxTabLabel()).toBe('Inbox, 19 new'));
    expect(await screen.findByText('4 WiFi device requests', HIDDEN)).toBeTruthy();
    await settle(app, 150);

    const after = reads(server);
    expect(after.wifi - before.wifi).toBe(1);
    expect(after.home - before.home).toBe(1);
    expect(after.counts - before.counts).toBe(1);
    // An approver's WiFi screen also holds the list of pending requests, and it is asked again as well. Today it is asked twice
    // for the one notice: once by the notice's key and once because the person's own state answered again (reported to
    // A-APP-51 in docs/qa/wave-a-integration.md). More than two would be a loop.
    expect(after.requests - before.requests).toBeGreaterThanOrEqual(1);
    expect(after.requests - before.requests).toBeLessThanOrEqual(2);
    // Each refetch is the person's own, authenticated read.
    expect(server.requests('GET /wifi').every((request) => request.bearer === app.token)).toBe(true);
  });

  it('is one request each even when the relay delivers the same event twice', async () => {
    const { server, state } = adminPortal();
    const app = await renderApp({ session: 'admin', caps: [...CAPS, 'wifi.admin'], server, manifests: manifests(), settings: WITH_SOCKET });
    await screen.findByTestId('tabs-layout');
    await screen.findByText('3 WiFi device requests');
    await pushTo('/m/wifi');
    await screen.findByTestId('wifi-screen');
    const socket = await goLive(app);
    await settle(app);
    const before = reads(server);

    state.pending = 5;
    const notice = fakeNotice('wifi', 'device_request', 78, 'created');
    socket.emit([notice]);
    socket.emit([notice]);

    await screen.findByText('5 WiFi device requests', HIDDEN);
    await settle(app, 150);
    const after = reads(server);
    expect({ wifi: after.wifi - before.wifi, home: after.home - before.home, counts: after.counts - before.counts }).toEqual({ wifi: 1, home: 1, counts: 1 });
  });
});

// ---------------------------------------------------------------------------------------------------------
// Signing out
// ---------------------------------------------------------------------------------------------------------

describe('signing out with an entry still in the outbox', () => {
  /** An entry that stays pending: it is not due for a minute, so it is neither sent nor lost while the test runs. */
  const hold = (app: RoutedHarness) =>
    app.outbox().enqueue({
      module: 'notification',
      kind: 'read',
      method: 'POST',
      path: '/notifications/31/read',
      notBefore: Date.now() + 60_000,
    });

  it('asks first, says how many changes would be lost, and "Stay" keeps the session and the entry', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests() });
    await screen.findByTestId('home-screen');
    await goTo('/me');
    await screen.findByTestId('me-screen');
    await hold(app);

    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

    const sheet = within(await screen.findByTestId('action-sheet'));
    expect(sheet.getByText('Sign out with unsent changes?')).toBeTruthy();
    expect(sheet.getByText('1 change has not been sent yet. If you sign out now, it will be lost.')).toBeTruthy();
    // Nothing has happened yet: the person is signed in, no logout was sent, the entry is still there.
    expect(getSession().status).toBe('signedIn');
    expect(server.requests('POST /auth/logout')).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await settle(app);
    expect(getSession().status).toBe('signedIn');
    expect(server.requests('POST /auth/logout')).toHaveLength(0);
    expect(await app.outbox().pendingCount()).toBe(1);
  });

  it('"Sign out anyway" ends the session with its own token and leaves no entry behind', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests() });
    await screen.findByTestId('home-screen');
    await goTo('/me');
    await screen.findByTestId('me-screen');
    const token = app.token;
    await hold(app);

    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    await waitFor(() => expect(server.requests('POST /auth/logout')).toHaveLength(1));
    expect(server.requests('POST /auth/logout')[0].bearer).toBe(token);
    await waitFor(async () => expect(await app.outbox().list({ allUsers: true, states: ['pending', 'sending', 'done', 'dead'] })).toEqual([]));
    // The held write never reached the server.
    expect(server.requests('POST /notifications/:id/read')).toHaveLength(0);
    await waitFor(() => expect(app.pathname()).toBe('/sign-in'));
  });

  it('without anything waiting, asks once and signs out', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests() });
    await screen.findByTestId('home-screen');
    await goTo('/me');
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    const sheet = within(await screen.findByTestId('action-sheet'));
    expect(sheet.getByText('Sign out?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));
    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    expect(server.requests('POST /auth/logout')).toHaveLength(1);
    expect(app.me?.user.staff_id).toBe('TEST0004');
  });
});

// ---------------------------------------------------------------------------------------------------------
// The WiFi code on a phone, and End shift
// ---------------------------------------------------------------------------------------------------------

describe('the WiFi code on the phone', () => {
  const STAFF_ID = 'TEST0004';

  it('on a personal phone is kept in the secure store for the offline screen, and signing out removes it', async () => {
    const { server } = ordinaryPortal();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests() });
    await screen.findByTestId('home-screen');
    await pushTo('/m/wifi');
    await screen.findByTestId('wifi-screen');

    // The control: the code is written for this person while the screen shows it.
    await waitFor(async () => expect(await secure.get(`wifi.code.${STAFF_ID}`)).not.toBeNull());
    expect(JSON.parse((await secure.get('wifi.codes')) ?? '[]')).toEqual([`wifi.code.${STAFF_ID}`]);

    await goTo('/me');
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    await waitFor(async () => expect(await secure.get(`wifi.code.${STAFF_ID}`)).toBeNull());
    expect(await secure.get('wifi.codes')).toBeNull();
    expect(app.me?.user.staff_id).toBe(STAFF_ID);
  });
});

describe('End shift on a shared phone (review focus 4)', () => {
  const STAFF_ID = 'TEST0005';
  /** The shared gate account: the server grants it the six modules' keys like anybody else. */
  const gate = () => meFixture('security', { capabilities: [...CAPS.filter((cap) => cap !== 'me.pin' && cap !== 'me.biometric')] });

  /** A shared-phone portal: the gate person's profile is theirs. */
  function gatePortal() {
    const parts = ordinaryPortal();
    parts.profilePortal.user.staff_id = STAFF_ID;
    parts.profilePortal.user.name = 'Test Gate';
    return parts;
  }

  it('leaves no WiFi code in the secure store, no cached profile and no outbox entry', async () => {
    const { server } = gatePortal();
    const app = await renderApp({ session: gate(), shared: true, server, manifests: manifests() });
    await screen.findByTestId('home-screen');
    expect(app.me?.shared_device).toBe(true);

    // The person looks at the WiFi code and at their profile.
    await pushTo('/m/wifi');
    await screen.findByTestId('wifi-screen');
    await waitFor(() => expect(server.requests('GET /wifi')).toHaveLength(1));
    await fireEvent.press(await screen.findByLabelText('Show code'));
    expect(await screen.findByText(/coral/)).toBeTruthy();
    await pushTo('/m/profile');
    await waitFor(() => expect(server.requests('GET /me/profile').length).toBeGreaterThan(0));
    await waitFor(() => expect(app.client.getQueriesData({ queryKey: ['profile'] }).length).toBeGreaterThan(0));
    await settle(app);

    // A shared phone never keeps the code in the secure store (and the profile is held in memory only).
    expect(await secure.get(`wifi.code.${STAFF_ID}`)).toBeNull();
    expect(await secure.get('wifi.codes')).toBeNull();
    // A leftover from an older build or a crash would be taken by the wipe: put one there and see it go.
    await secure.set('wifi.codes', JSON.stringify([`wifi.code.${STAFF_ID}`]));
    await secure.set(`wifi.code.${STAFF_ID}`, JSON.stringify({ v: 1, code: 'coralmoon47', parts: ['coral', 'moon', '47'], rotatedAt: null, savedAt: 1 }));

    // A write that is still waiting.
    await app.outbox().enqueue({
      module: 'notification',
      kind: 'read',
      method: 'POST',
      path: '/notifications/31/read',
      notBefore: Date.now() + 60_000,
    });
    expect(await app.outbox().pendingCount()).toBe(1);

    // Back to Home, where the shell floats End shift over the bottom of the screen.
    await goTo('/home');
    await fireEvent.press(await screen.findByTestId('end-shift'));
    const sheet = within(await screen.findByTestId('action-sheet'));
    expect(sheet.getByText('End your shift?')).toBeTruthy();
    expect(sheet.getByText(/1 change has not been sent yet/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    await waitFor(() => expect(server.requests('POST /auth/logout')).toHaveLength(1));

    // Nothing of the first person is left for the next one.
    expect(await secure.get(`wifi.code.${STAFF_ID}`)).toBeNull();
    expect(await secure.get('wifi.codes')).toBeNull();
    expect(await app.outbox().list({ allUsers: true, states: ['pending', 'sending', 'done', 'dead'] })).toEqual([]);
    expect(cachedAnswers(app)).toEqual([]);
    expect(await AsyncStorage.getItem(PERSIST_KEY)).toBeNull();
    expect(await stored.token.get()).toBeNull();
    expect(server.requests('POST /notifications/:id/read')).toHaveLength(0);
    await waitFor(() => expect(app.pathname()).toBe('/sign-in'));
  });

  it('does the same when the phone is offline at that moment: the wipe is immediate, the logout waits for the network', async () => {
    const { server } = gatePortal();
    const app = await renderApp({ session: gate(), shared: true, server, manifests: manifests() });
    await screen.findByTestId('home-screen');
    await pushTo('/m/wifi');
    await screen.findByTestId('wifi-screen');
    await waitFor(() => expect(server.requests('GET /wifi')).toHaveLength(1));
    await secure.set('wifi.codes', JSON.stringify([`wifi.code.${STAFF_ID}`]));
    await secure.set(`wifi.code.${STAFF_ID}`, JSON.stringify({ v: 1, code: 'coralmoon47', parts: ['coral', 'moon', '47'], rotatedAt: null, savedAt: 1 }));
    await goTo('/home');
    const token = app.token;

    await app.setOnline(false);
    await fireEvent.press(await screen.findByTestId('end-shift'));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));
    await waitFor(() => expect(getSession().status).toBe('signedOut'));

    // The phone shows nothing of the person while still offline.
    expect(await secure.get(`wifi.code.${STAFF_ID}`)).toBeNull();
    expect(cachedAnswers(app)).toEqual([]);
    expect(server.requests('POST /auth/logout')).toHaveLength(0);

    // Back online: the ended session is logged out with its own token.
    await app.setOnline(true);
    await waitFor(() => expect(server.requests('POST /auth/logout')).toHaveLength(1));
    expect(server.requests('POST /auth/logout')[0].bearer).toBe(token);
  });
});
