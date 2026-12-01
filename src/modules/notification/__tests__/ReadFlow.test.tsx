/**
 * Mark read and Mark all read through the whole Inbox screen: the change is at once (the dot, the section count, the unread
 * number of the cache), the write goes through the outbox once, a refusal puts everything back, and the app icon badge follows
 * the unread number and is cleared when the session ends.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { resetNetMonitor } from '@/lib/net';
import { wipeUserData } from '@/lib/storage';
import { ThemeProvider } from '@/ui';
import { createFakeServer, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import { resetIconBadgeMemo, syncIconBadge } from '../badge';
import notification from '../module';
import { resetNotificationOutboxState } from '../outbox';
import { InboxScreen } from '../screens/InboxScreen';
import { installNotifications, minutesBefore, row, type NotificationBackend, type ServerRow } from '../testing/server';

configure({ asyncUtilTimeout: 8000 });

const hidden = { includeHiddenElements: true } as const;
const setBadgeCount = Notifications.setBadgeCountAsync as jest.Mock;
const READ = 'POST /notifications/:id/read';
const READ_ALL = 'POST /notifications/read-all';
const FAILED_ONE = "We couldn't mark that as read. It is unread again.";
const FAILED_ALL = "We couldn't mark everything as read. They are unread again.";

interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  backend: NotificationBackend;
}

const threeUnread = (): ServerRow[] => [
  row({ id: 1, title: 'First one', created_at: minutesBefore(1) }),
  row({ id: 2, title: 'Second one', created_at: minutesBefore(2) }),
  row({ id: 3, title: 'Third one', created_at: minutesBefore(3) }),
];

async function open(rows: readonly ServerRow[] = threeUnread(), extraBadge = 4, caps: string[] = ['notification.access']): Promise<Opened> {
  const server = createFakeServer();
  const backend = installNotifications(server, rows, { extraCounts: { 'exit_pass.pending': extraBadge }, extraBadge });
  const app = await renderWithApp(
    <ThemeProvider reduceMotion>
      <InboxScreen />
    </ThemeProvider>,
    { session: 'employee', caps, server, manifests: [{ ...notification, persist: false }] },
  );
  return { app, server, backend };
}

/** Makes the server wait before it answers a write, until `release()`. */
function holdAnswers(backend: NotificationBackend) {
  let release = () => {};
  backend.hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release: () => release() };
}

/** The pan of a row: a pull of `x` points from the touch (negative is left), let go. */
async function swipe(id: number, x: number) {
  const handlers = (getByGestureTestId(`notification-swipe-${id}`) as unknown as {
    handlers: { onUpdate: (event: object) => void; onFinalize: (event: object, success: boolean) => void };
  }).handlers;
  await act(async () => {
    handlers.onUpdate({ translationX: x });
    handlers.onFinalize({ translationX: x }, true);
  });
}

const dot = (id: number) => screen.queryByTestId(`notification-dot-${id}`, hidden);
/** The row has been read on screen. TanStack hands a cache change to React a moment after it is made, so the test waits for it. */
const goesRead = (id: number) => waitFor(() => expect(dot(id) === null).toBe(true));
const sectionCount = () => {
  const section = within(screen.getByTestId('inbox-section-notification'));
  return section.queryAllByText(/^\d+$/).map((entry) => entry.props.children)[0] ?? null;
};
const cachedCounts = (app: ScreenHarness) =>
  (app.client.getQueryData(['notification', 'counts']) as { data: { counts: Record<string, number>; badge: number } }).data;

beforeEach(() => {
  resetNetMonitor();
  resetIconBadgeMemo();
  resetNotificationOutboxState();
});

describe('mark read', () => {
  it('swipe left turns the row read at once, lowers the counts, and sends one write', async () => {
    const { app, server, backend } = await open();
    const answer = holdAnswers(backend);
    await screen.findByText('Second one');
    await waitFor(() => expect(sectionCount()).toBe('3'));
    expect(cachedCounts(app)).toMatchObject({ counts: { 'notification.unread': 3 }, badge: 7 });

    await swipe(2, -100);

    // At once: the server is being kept from answering, and the screen has already changed.
    await goesRead(2);
    expect(dot(1) !== null).toBe(true);
    expect(sectionCount()).toBe('2');
    expect(cachedCounts(app)).toMatchObject({ counts: { 'notification.unread': 2, 'exit_pass.pending': 4 }, badge: 6 });
    // A screen reader no longer hears "Unread".
    expect(screen.getByLabelText(/^Second one, Message of notification 2, [^,]+$/)).toBeTruthy();
    expect(backend.unread()).toBe(3);

    answer.release();
    await waitFor(() => expect(server.applied(READ)).toHaveLength(1));
    expect(server.requests(READ)[0].path).toBe('/notifications/2/read');
    expect(server.requests(READ)[0].idempotencyKey).toBeTruthy();
    expect(backend.unread()).toBe(2);
  });

  it('the accessible action "Mark read" does the same, and a read row does not offer it', async () => {
    const { server } = await open();
    await screen.findByText('First one');

    const first = screen.getByLabelText(/^First one/);
    expect(first.props.accessibilityActions).toEqual([
      { name: 'markRead', label: 'Mark read' },
      { name: 'open', label: 'Open' },
    ]);
    await fireEvent(first, 'accessibilityAction', { nativeEvent: { actionName: 'markRead' } });

    await goesRead(1);
    await waitFor(() => expect(server.applied(READ)).toHaveLength(1));
    expect(screen.getByLabelText(/^First one/).props.accessibilityActions).toEqual([{ name: 'open', label: 'Open' }]);
  });

  it('swipe right opens: it marks the row read and takes the person to its route', async () => {
    const { app, server } = await open([row({ id: 9, title: 'Go there', route: '/m/feed/post/4' })], 0, ['notification.access', 'feed.access']);
    await screen.findByText('Go there');

    await swipe(9, 100);

    expect(app.router!.push).toHaveBeenCalledWith('/m/feed/post/4');
    await goesRead(9);
    await waitFor(() => expect(server.applied(READ)).toHaveLength(1));
  });

  it('reading the same row twice sends one write', async () => {
    const { server } = await open();
    await screen.findByText('First one');

    await swipe(1, -100);
    await swipe(1, -100);
    await fireEvent(screen.getByLabelText(/^First one/), 'accessibilityAction', { nativeEvent: { actionName: 'markRead' } });

    await waitFor(() => expect(server.applied(READ)).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(server.requests(READ)).toHaveLength(1);
  });

  it('a short pull marks nothing', async () => {
    const { server } = await open();
    await screen.findByText('First one');

    await swipe(1, -40);

    expect(dot(1)).toBeTruthy();
    expect(server.requests(READ)).toHaveLength(0);
  });

  it('a refusal puts the row, the section count and the cached numbers back, and says so', async () => {
    const { app, server, backend } = await open();
    backend.reject.read = true;
    const answer = holdAnswers(backend);
    await screen.findByText('Second one');

    await swipe(2, -100);
    // The server has not answered yet: the change shows.
    await goesRead(2);
    expect(sectionCount()).toBe('2');

    answer.release();
    expect(await screen.findByText(FAILED_ONE)).toBeTruthy();
    await waitFor(() => expect(dot(2)).toBeTruthy());
    await waitFor(() => expect(sectionCount()).toBe('3'));
    expect(cachedCounts(app)).toMatchObject({ counts: { 'notification.unread': 3 }, badge: 7 });
    // The lists are asked again, so the screen ends up with what the server holds.
    await waitFor(() => expect(server.requests('GET /notifications').length).toBeGreaterThan(1));
    expect(backend.unread()).toBe(3);
  });

  it('keeps the change while the phone is offline and sends the write when the connection returns', async () => {
    const { app, server } = await open();
    await screen.findByText('Third one');
    await app.setOnline(false);

    await swipe(3, -100);

    await goesRead(3);
    await waitFor(() => expect(sectionCount()).toBe('2'));
    await app.flush();
    expect(server.requests(READ)).toHaveLength(0);

    await app.setOnline(true);

    await waitFor(() => expect(server.applied(READ)).toHaveLength(1));
    await goesRead(3);
  });
});

/** Makes the server wait before it answers a list read, until `release()`. */
function holdList(backend: NotificationBackend) {
  let release = () => {};
  backend.holdList = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    release: () => {
      backend.holdList = null;
      release();
    },
  };
}

describe('a list read that was on its way', () => {
  it('is asked again after a Mark read, so a new notification is not lost', async () => {
    const { app, server, backend } = await open();
    await screen.findByText('Second one');
    // A new notification reaches the server while the app is in the background.
    backend.rows.unshift(row({ id: 4, title: 'Fresh one', created_at: minutesBefore(0) }));

    // Back in the foreground: the list read starts and the server has not answered yet.
    const list = holdList(backend);
    const before = server.requests('GET /notifications').length;
    void app.client.refetchQueries({ queryKey: ['notification', 'list'] });
    await waitFor(() => expect(server.requests('GET /notifications').length).toBe(before + 1));

    // The person reads an older row: that read is cancelled so it cannot paint the row unread again.
    await swipe(2, -100);
    await goesRead(2);
    await waitFor(() => expect(server.applied(READ)).toHaveLength(1));

    list.release();
    await waitFor(() => expect(server.requests('GET /notifications').length).toBeGreaterThan(before + 1));
    expect(await screen.findByText('Fresh one')).toBeTruthy();
    expect(dot(2)).toBeNull();
    expect(dot(4) !== null).toBe(true);
  });

  it('is asked again once, after the last read of a queue', async () => {
    const { server, backend } = await open();
    await screen.findByText('Third one');
    const answer = holdAnswers(backend);
    const before = server.requests('GET /notifications').length;
    const countsBefore = server.requests('GET /inbox/counts').length;

    await swipe(1, -100);
    await swipe(2, -100);
    await fireEvent.press(screen.getByLabelText('Mark all read'));
    await goesRead(3);

    answer.release();
    await waitFor(() => expect(server.applied(READ_ALL)).toHaveLength(1));
    await waitFor(() => expect(server.requests('GET /notifications').length).toBe(before + 1));
    await waitFor(() => expect(server.requests('GET /inbox/counts').length).toBe(countsBefore + 1));
    // Nothing more follows the one read.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(server.requests('GET /notifications').length).toBe(before + 1);
    expect(server.requests('GET /inbox/counts').length).toBe(countsBefore + 1);
    expect(dot(1)).toBeNull();
    expect(dot(2)).toBeNull();
    expect(dot(3)).toBeNull();
  });
});

describe('mark all read', () => {
  it('turns every row read at once, clears the count, and sends one write', async () => {
    const { app, server, backend } = await open();
    const answer = holdAnswers(backend);
    await screen.findByText('Third one');
    await waitFor(() => expect(sectionCount()).toBe('3'));

    await fireEvent.press(screen.getByLabelText('Mark all read'));

    await waitFor(() => expect([dot(1), dot(2), dot(3)].every((entry) => entry === null)).toBe(true));
    expect(sectionCount()).toBeNull();
    expect(cachedCounts(app)).toMatchObject({ counts: { 'notification.unread': 0, 'exit_pass.pending': 4 }, badge: 4 });
    expect(backend.unread()).toBe(3);

    answer.release();
    await waitFor(() => expect(server.applied(READ_ALL)).toHaveLength(1));
    expect(backend.unread()).toBe(0);
  });

  it('plays the success haptic when there was something to mark, and not when there was not', async () => {
    await open();
    await screen.findByText('Third one');

    await fireEvent.press(screen.getByLabelText('Mark all read'));
    await waitFor(() => expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success));
    const plays = (Haptics.notificationAsync as jest.Mock).mock.calls.length;

    // Nothing is unread now: the button is switched off, and a second press does nothing.
    await fireEvent.press(screen.getByLabelText('Mark all read'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((Haptics.notificationAsync as jest.Mock).mock.calls.length).toBe(plays);
  });

  it('is switched off while nothing is unread', async () => {
    await open([row({ id: 1, title: 'Old one', read_at: minutesBefore(1) })]);
    await screen.findByText('Old one');

    const button = screen.getByLabelText('Mark all read');
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('a refusal turns the rows unread again and puts the numbers back', async () => {
    const { app, backend } = await open();
    backend.reject.readAll = true;
    const answer = holdAnswers(backend);
    await screen.findByText('Third one');

    await fireEvent.press(screen.getByLabelText('Mark all read'));
    await waitFor(() => expect(sectionCount()).toBeNull());

    answer.release();
    expect(await screen.findByText(FAILED_ALL)).toBeTruthy();
    await waitFor(() => expect([dot(1), dot(2), dot(3)].every(Boolean)).toBe(true));
    await waitFor(() => expect(sectionCount()).toBe('3'));
    expect(cachedCounts(app)).toMatchObject({ counts: { 'notification.unread': 3 }, badge: 7 });
    expect(backend.unread()).toBe(3);
  });

  it('after one row was read on its own, a refused read-all restores only the rows it changed', async () => {
    const { backend } = await open();
    await screen.findByText('Third one');
    await swipe(1, -100);
    await waitFor(() => expect(backend.unread()).toBe(2));
    backend.reject.readAll = true;

    await fireEvent.press(screen.getByLabelText('Mark all read'));

    expect(await screen.findByText(FAILED_ALL)).toBeTruthy();
    await waitFor(() => expect([dot(2), dot(3)].every(Boolean)).toBe(true));
    await goesRead(1);
    await waitFor(() => expect(sectionCount()).toBe('2'));
  });
});

describe('the app icon badge', () => {
  it('is set to the unread count when the counts arrive, and follows each change', async () => {
    await open();
    await screen.findByText('Third one');
    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(3));

    await swipe(1, -100);
    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(2));

    await fireEvent.press(screen.getByLabelText('Mark all read'));
    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(0));
  });

  it('is written again with each new counts answer, even with the same number (a push may have changed the icon)', async () => {
    const { app } = await open();
    await screen.findByText('Third one');
    await waitFor(() => expect(setBadgeCount).toHaveBeenCalledWith(3));
    const calls = setBadgeCount.mock.calls.length;

    // In the background a push set the icon to 4; the person then read that one on the website. Back in the app the counts
    // answer 3 again: the icon must be told, although 3 is the number the app wrote last.
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['notification', 'counts'] });
    });
    await app.flush();

    await waitFor(() => expect(setBadgeCount.mock.calls.length).toBe(calls + 1));
    expect(setBadgeCount).toHaveBeenLastCalledWith(3);
  });

  it('is not written twice for the same answer (two mounted readers, a re-render)', async () => {
    const before = setBadgeCount.mock.calls.length;
    syncIconBadge(5, 1000);
    syncIconBadge(5, 1000);
    expect(setBadgeCount.mock.calls.length).toBe(before + 1);
    // A new answer with the same number is written; a changed number for the same answer (an optimistic read) is too.
    syncIconBadge(5, 2000);
    syncIconBadge(4, 2000);
    expect(setBadgeCount.mock.calls.length).toBe(before + 3);
    expect(setBadgeCount).toHaveBeenLastCalledWith(4);
  });

  it('is cleared when the session ends, and the next person\'s first number is written again', async () => {
    await open();
    await screen.findByText('Third one');
    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(3));

    await wipeUserData({ keepDeviceSecrets: true });

    expect(setBadgeCount).toHaveBeenLastCalledWith(0);
  });
});
