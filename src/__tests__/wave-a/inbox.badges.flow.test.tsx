/**
 * Wave A, the Inbox badges through the whole app (A-APP-90 acceptance 3): the Inbox tab badge follows `counts.badge` from
 * `GET /inbox/counts`, the app icon badge follows the unread notification count, and both update after a notification notice
 * and after "Mark all read". The shell and the notification module are real, so are the realtime manager and the outbox; the
 * network (the fake server), the relay (the fake socket) and the phone's foreground state are fake.
 *
 * The server's badge differs from the unread number on purpose (two exit passes also wait on this person): the tab shows the
 * server's number, the icon shows the unread one.
 */
import * as Notifications from 'expo-notifications';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { PULSE_COUNTS_FRESH_MS } from '@/features/shell/wiring';
import feed from '@/modules/feed/module';
import freedomMenu from '@/modules/freedom_menu/module';
import home from '@/modules/home/module';
import { installFeedRoutes, post } from '@/modules/feed/testing/fixtures';
import notification from '@/modules/notification/module';
import { installNotifications, row, type NotificationBackend } from '@/modules/notification/testing/server';
import profile from '@/modules/profile/module';
import { installProfileRoutes } from '@/modules/profile/components/portal.testing';
import wifi from '@/modules/wifi/module';
import { installWifiRoutes } from '@/modules/wifi/testing/portal';
import { createFakeServer, fakeNotice, fakeSocket, ok, renderApp, type FakeServer, type RoutedHarness } from '@/testing';

import homeEmployee from '@/modules/home/__tests__/fixtures/home-employee.json';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 8000 });

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };
const PULSE_ONLY = { realtime: { versions: true, socket: false, poll_seconds: 30, ...RELAY } };

const CAPS = ['home.access', 'feed.access', 'feed.react', 'notification.access', 'profile.access', 'me.access', 'wifi.access', 'wifi.menu', 'freedom_menu.access', 'freedom_menu.menu'];
const manifests = () => [home, feed, notification, profile, wifi, freedomMenu].map((manifest) => ({ ...manifest, persist: false }));

/** Two other things wait on this person besides the three unread notifications: the server's badge is 5, the unread number 3. */
const OTHER_WAITING = 2;

interface World {
  app: RoutedHarness;
  server: FakeServer;
  backend: NotificationBackend;
}

async function openApp(settings: typeof WITH_SOCKET | typeof PULSE_ONLY = WITH_SOCKET): Promise<World> {
  const server = createFakeServer();
  server.get('/home', ok(homeEmployee));
  installFeedRoutes(server, { items: [post(1)] });
  installProfileRoutes(server);
  installWifiRoutes(server);
  const backend = installNotifications(server, [row({ id: 11 }), row({ id: 12 }), row({ id: 13 })], {
    extraCounts: { 'exit_pass.pending': OTHER_WAITING },
    extraBadge: OTHER_WAITING,
  });
  const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests(), settings });
  await screen.findByTestId('tabs-layout');
  return { app, server, backend };
}

const tabBadge = () => screen.queryByTestId('tab-inbox-badge');
const tabBadgeText = () => {
  const node = tabBadge();
  return node ? String(within(node).getAllByText(/./)[0].props.children) : null;
};
/** The last number the app wrote to the icon, or null when it never wrote one. */
const iconBadge = (): number | null => {
  const calls = (Notifications.setBadgeCountAsync as jest.Mock).mock.calls;
  return calls.length === 0 ? null : (calls[calls.length - 1][0] as number);
};
const countsReads = (server: FakeServer) => server.requests('GET /inbox/counts').length;

async function settle(app: RoutedHarness, ms = 60) {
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

describe('the Inbox tab badge', () => {
  it('shows counts.badge from GET /inbox/counts, not the number of unread notifications', async () => {
    const { app, server, backend } = await openApp();

    await waitFor(() => expect(tabBadge()).toBeTruthy());
    expect(tabBadgeText()).toBe('5');
    expect(screen.getByTestId('tab-inbox').props.accessibilityLabel).toBe('Inbox, 5 new');
    expect(backend.unread()).toBe(3);
    // One request serves the tab badge, the Inbox section and Home's bell: they share the one cache entry.
    await settle(app);
    expect(countsReads(server)).toBe(1);
    expect(server.requests('GET /inbox/counts')[0].bearer).toBe(app.token);
  });

  it('has no badge when nothing waits', async () => {
    const server = createFakeServer();
    server.get('/home', ok(homeEmployee));
    installFeedRoutes(server, { items: [post(1)] });
    installProfileRoutes(server);
    installNotifications(server, []);
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: manifests(), settings: WITH_SOCKET });
    await screen.findByTestId('tabs-layout');
    await waitFor(() => expect(server.requests('GET /inbox/counts')).toHaveLength(1));
    await settle(app);
    expect(tabBadge()).toBeNull();
    expect(screen.getByTestId('tab-inbox').props.accessibilityLabel).toBe('Inbox');
  });
});

describe('the app icon badge', () => {
  it('follows the unread notification count (3), whatever the tab says (5)', async () => {
    await openApp();
    await waitFor(() => expect(iconBadge()).toBe(3));
    expect(tabBadgeText()).toBe('5');
  });
});

describe('after a notification notice', () => {
  it('moves the tab badge to the new server badge and the icon to the new unread number', async () => {
    const { app, server, backend } = await openApp();
    await waitFor(() => expect(tabBadgeText()).toBe('5'));
    await waitFor(() => expect(iconBadge()).toBe(3));
    const socket = await goLive(app);
    const before = countsReads(server);

    // A fourth notification arrives: the server's counts change, the relay says "notification item created".
    backend.rows.unshift(row({ id: 14 }));
    socket.emit([fakeNotice('notification', 'item', 14, 'created')]);

    await waitFor(() => expect(tabBadgeText()).toBe('6'));
    await waitFor(() => expect(iconBadge()).toBe(4));
    await settle(app);
    expect(countsReads(server)).toBe(before + 1);
  });

  it('also follows a read made on another phone ("notification item read")', async () => {
    const { app, backend } = await openApp();
    await waitFor(() => expect(tabBadgeText()).toBe('5'));
    const socket = await goLive(app);

    backend.rows[0].read_at = new Date().toISOString();
    socket.emit([fakeNotice('notification', 'item', backend.rows[0].id, 'read')]);

    await waitFor(() => expect(tabBadgeText()).toBe('4'));
    await waitFor(() => expect(iconBadge()).toBe(2));
  });
});

describe('after "Mark all read"', () => {
  it('moves the icon to 0 and the tab badge to what else waits, and the write goes out once', async () => {
    const { app, server, backend } = await openApp();
    await waitFor(() => expect(tabBadgeText()).toBe('5'));
    await waitFor(() => expect(iconBadge()).toBe(3));

    await act(async () => {
      router.navigate('/inbox' as never);
    });
    expect(await screen.findByTestId('inbox-screen')).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText('Mark all read'));

    await waitFor(() => expect(server.applied('POST /notifications/read-all')).toHaveLength(1));
    await waitFor(() => expect(iconBadge()).toBe(0));
    await waitFor(() => expect(tabBadgeText()).toBe(String(OTHER_WAITING)));
    await settle(app);
    expect(backend.unread()).toBe(0);
    expect(server.requests('POST /notifications/read-all')[0].idempotencyKey).toBeTruthy();
    // After the write settles the counts are asked again once, so the screen ends with what the server holds.
    expect(tabBadgeText()).toBe(String(OTHER_WAITING));
    expect(iconBadge()).toBe(0);
  });

  it('puts the numbers back when the server refuses for good', async () => {
    const { app, server, backend } = await openApp();
    await waitFor(() => expect(tabBadgeText()).toBe('5'));
    backend.reject.readAll = true;

    await act(async () => {
      router.navigate('/inbox' as never);
    });
    await fireEvent.press(await screen.findByLabelText('Mark all read'));

    await waitFor(() => expect(server.requests('POST /notifications/read-all').length).toBeGreaterThan(0));
    await settle(app, 120);
    // Refused (409): the rows are unread again, the tab says 5 and the icon says 3.
    await waitFor(() => expect(tabBadgeText()).toBe('5'));
    await waitFor(() => expect(iconBadge()).toBe(3));
    expect(backend.unread()).toBe(3);
  });
});

describe('with no socket, each pulse answer asks the counts again', () => {
  it('catches up with a change that moved no module version', async () => {
    const { app, server, backend } = await openApp(PULSE_ONLY);
    await waitFor(() => expect(tabBadgeText()).toBe('5'));
    await settle(app);
    expect(server.requests('GET /sync/pulse').length).toBeGreaterThan(0);
    // The pulse leaves counts alone that were read a moment ago; let them age a little first.
    await new Promise((resolve) => setTimeout(resolve, PULSE_COUNTS_FRESH_MS + 200));
    const reads = countsReads(server);
    const pulses = server.requests('GET /sync/pulse').length;

    // Something that waits on the person changed on the website: no notice, no version moved. The next pulse answer is the hook.
    backend.rows.unshift(row({ id: 21 }), row({ id: 22 }));
    await app.appState.set('background');
    await app.appState.set('active');

    await waitFor(() => expect(server.requests('GET /sync/pulse').length).toBe(pulses + 1));
    await waitFor(() => expect(tabBadgeText()).toBe('7'));
    await waitFor(() => expect(iconBadge()).toBe(5));
    expect(countsReads(server)).toBe(reads + 1);
  });
});
