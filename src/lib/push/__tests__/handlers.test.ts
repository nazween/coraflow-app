import { resolveLink } from '@/lib/links';

import { FOREGROUND_BEHAVIOR, installPushHandlers, pushDataOf, resetPushHandlersForTests } from '../handlers';
import { LAST_OPENED_KEY } from '../records';
import { resetPushStateForTests } from '../state';
import { TAP_ACTION, createFakeDeps, makeNotification, makeResponse } from '../testing/fakeDeps';
import type { PushData } from '../types';

beforeEach(() => {
  resetPushStateForTests();
  resetPushHandlersForTests();
});

/** Lets the queued promise callbacks of a tap run. */
const settle = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

function install(h: ReturnType<typeof createFakeDeps>) {
  const opened: PushData[] = [];
  const foreground: PushData[] = [];
  const handle = installPushHandlers(
    { onOpen: (data) => void opened.push(data), onForeground: (data) => void foreground.push(data) },
    h.deps,
  );
  return { handle, opened, foreground };
}

describe('installPushHandlers: foreground presentation', () => {
  it('shows a notification that arrives while the app is open as a banner, in the list, with the sound', async () => {
    const h = createFakeDeps();
    install(h);

    const behavior = await h.state.handler?.handleNotification(makeNotification('n1', { type: 'task_assigned' }));

    expect(behavior).toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true });
    expect(behavior).toEqual(FOREGROUND_BEHAVIOR);
  });

  it('behaves the same on Android', async () => {
    const h = createFakeDeps({ platform: 'android' });
    install(h);
    await expect(h.state.handler?.handleNotification(makeNotification('n1'))).resolves.toEqual(FOREGROUND_BEHAVIOR);
  });

  it('tells the shell about each foreground notification with its data', () => {
    const h = createFakeDeps();
    const { foreground } = install(h);

    h.arrive(makeNotification('n1', { type: 'trip_created', url: '/trips', notification_id: '77' }));

    expect(foreground).toEqual([{ type: 'trip_created', url: '/trips', notification_id: '77' }]);
  });

  it('survives an onForeground callback that throws', () => {
    const h = createFakeDeps();
    installPushHandlers(
      {
        onOpen: () => undefined,
        onForeground: () => {
          throw new Error('boom');
        },
      },
      h.deps,
    );
    expect(() => h.arrive(makeNotification('n1'))).not.toThrow();
  });

  it('creates the Android channels at start-up, and not on iOS', async () => {
    const android = createFakeDeps({ platform: 'android' });
    install(android);
    await settle();
    expect(android.state.channels.map((channel) => channel.id)).toEqual(['push-notifications-channel', 'push-quiet']);

    const ios = createFakeDeps({ platform: 'ios' });
    install(ios);
    await settle();
    expect(ios.state.channels).toEqual([]);
  });
});

describe('installPushHandlers: taps', () => {
  it('a tap while the app is open or in the background calls onOpen once with the push data', async () => {
    const h = createFakeDeps();
    const { opened } = install(h);
    await settle();

    h.tap(makeResponse('n1', { type: 'exit_pass_update', url: '/exitpass', route: '/m/exit_pass/123', notification_id: '9' }));
    await settle();

    expect(opened).toEqual([{ type: 'exit_pass_update', url: '/exitpass', route: '/m/exit_pass/123', notification_id: '9' }]);
  });

  it('a cold start from a tap calls onOpen once and clears the stored response', async () => {
    const h = createFakeDeps();
    h.state.lastResponse = makeResponse('n1', { route: '/m/tasks/5' });
    const { handle, opened } = install(h);

    await handle.ready;

    expect(opened).toEqual([{ route: '/m/tasks/5' }]);
    expect(h.calls).toContain('notifications.clearLastNotificationResponse');
  });

  it('does nothing at start when no tap launched the app', async () => {
    const h = createFakeDeps();
    const { handle, opened } = install(h);
    await handle.ready;
    expect(opened).toEqual([]);
  });

  it('reports one tap once when the cold-start read and the listener both deliver it (listener first)', async () => {
    const h = createFakeDeps();
    const response = makeResponse('n1', { route: '/m/tasks/5' });
    h.state.lastResponse = response;
    const { handle, opened } = install(h);

    h.tap(response);
    await handle.ready;
    await settle();

    expect(opened).toHaveLength(1);
  });

  it('reports one tap once when the cold-start read and the listener both deliver it (cold start first)', async () => {
    const h = createFakeDeps();
    const response = makeResponse('n1', { route: '/m/tasks/5' });
    h.state.lastResponse = response;
    const { handle, opened } = install(h);

    await handle.ready;
    h.tap(response);
    await settle();

    expect(opened).toHaveLength(1);
  });

  it('de-duplicates by notification identifier: the same tap twice is one call, two notifications are two', async () => {
    const h = createFakeDeps();
    const { opened } = install(h);
    await settle();

    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    h.tap(makeResponse('n2', { route: '/m/a/2' }));
    await settle();

    expect(opened.map((data) => data.route)).toEqual(['/m/a/1', '/m/a/2']);
  });

  it('ignores an action other than the plain tap', async () => {
    const h = createFakeDeps();
    const { opened } = install(h);
    await settle();

    h.tap(makeResponse('n1', { route: '/m/a/1' }, 'com.apple.UNNotificationDismissActionIdentifier'));
    await settle();

    expect(opened).toEqual([]);
    expect(TAP_ACTION).not.toBe('com.apple.UNNotificationDismissActionIdentifier');
  });

  it('does not open an old notification again when the app is launched from it a second time', async () => {
    const h = createFakeDeps();
    const first = install(h);
    await first.handle.ready;
    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    await settle();
    expect(first.opened).toHaveLength(1);
    expect(h.store.has(LAST_OPENED_KEY)).toBe(true);

    // The next launch: a new process (nothing in memory), but Android replays the intent of the same notification.
    first.handle.remove();
    resetPushHandlersForTests();
    h.state.lastResponse = makeResponse('n1', { route: '/m/a/1' });
    const second = install(h);
    await second.handle.ready;

    expect(second.opened).toEqual([]);
    expect(h.calls.filter((name) => name === 'notifications.clearLastNotificationResponse').length).toBeGreaterThan(0);
  });

  it('opens a different notification at the next launch', async () => {
    const h = createFakeDeps();
    const first = install(h);
    await first.handle.ready;
    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    await settle();
    first.handle.remove();

    h.state.lastResponse = makeResponse('n2', { route: '/m/a/2' });
    const second = install(h);
    await second.handle.ready;

    expect(second.opened).toEqual([{ route: '/m/a/2' }]);
  });

  it('still opens when the last-opened record cannot be written', async () => {
    const h = createFakeDeps();
    h.fail.storageSet = true;
    const { opened } = install(h);
    await settle();

    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    await settle();

    expect(opened).toHaveLength(1);
  });

  it('keeps delivering after an onOpen that throws or rejects', async () => {
    const h = createFakeDeps();
    const seen: unknown[] = [];
    installPushHandlers(
      {
        onOpen: (data) => {
          seen.push(data.route);
          if (data.route === '/m/a/1') throw new Error('sync boom');
          if (data.route === '/m/a/2') return Promise.reject(new Error('async boom'));
          return undefined;
        },
      },
      h.deps,
    );
    await settle();

    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    h.tap(makeResponse('n2', { route: '/m/a/2' }));
    h.tap(makeResponse('n3', { route: '/m/a/3' }));
    await settle();

    expect(seen).toEqual(['/m/a/1', '/m/a/2', '/m/a/3']);
  });

  it('falls back to the delivery time and the data when a notification has no identifier', async () => {
    const h = createFakeDeps();
    const { opened } = install(h);
    await settle();
    const bare = { actionIdentifier: TAP_ACTION, notification: { date: 5, request: { content: { data: { route: '/m/a/1' } } } } };

    h.tap(bare);
    h.tap(bare);
    await settle();

    expect(opened).toHaveLength(1);
  });
});

describe('installPushHandlers: the shell hand-off', () => {
  it('gives onOpen data that resolveLink reads: route first, then the web url, then the inbox', async () => {
    const h = createFakeDeps();
    const answers: unknown[] = [];
    installPushHandlers(
      {
        onOpen: (data) =>
          void answers.push(resolveLink(data, { resolveWebUrl: (url) => (url === '/exitpass' ? '/m/exit_pass' : null) })),
      },
      h.deps,
    );
    await settle();

    h.tap(makeResponse('n1', { route: '/m/exit_pass/123', url: '/exitpass', notification_id: '9' }));
    h.tap(makeResponse('n2', { url: '/exitpass' }));
    h.tap(makeResponse('n3', { url: '/something-unknown', notification_id: '12' }));
    await settle();

    expect(answers).toEqual([{ route: '/m/exit_pass/123' }, { route: '/m/exit_pass' }, { fallback: 'inbox', notificationId: '12' }]);
  });
});

describe('installPushHandlers: install and remove', () => {
  it('remove() takes the listeners and the handler away, and later taps are ignored', async () => {
    const h = createFakeDeps();
    const { handle, opened } = install(h);
    await settle();

    handle.remove();
    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    await settle();

    expect(h.removed).toMatchObject({ received: 1, response: 1 });
    expect(h.state.handler).toBeNull();
    expect(opened).toEqual([]);
  });

  it('remove() twice is harmless', () => {
    const h = createFakeDeps();
    const { handle } = install(h);
    handle.remove();
    handle.remove();
    expect(h.removed.received).toBe(1);
  });

  it('installing again replaces the earlier install, so a tap is reported to the new callback only', async () => {
    const h = createFakeDeps();
    const first = install(h);
    const second = install(h);
    await settle();

    expect(h.removed).toMatchObject({ received: 1, response: 1 });
    // The fake keeps every listener it was given; the removed ones are marked as removed and must stay quiet.
    h.tap(makeResponse('n1', { route: '/m/a/1' }));
    await settle();

    expect(first.opened).toEqual([]);
    expect(second.opened).toHaveLength(1);
  });

  it('uses expo-notifications only: it never asks Firebase for messages or taps', async () => {
    const h = createFakeDeps();
    const { handle } = install(h);
    await handle.ready;
    h.tap(makeResponse('n1'));
    await settle();

    expect(h.calls.filter((name) => name.startsWith('messaging.'))).toEqual([]);
  });
});

describe('pushDataOf', () => {
  it('reads the FCM data keys from content.data', () => {
    expect(pushDataOf(makeNotification('n', { type: 't', url: '/tasks' }))).toEqual({ type: 't', url: '/tasks' });
  });

  it('returns a copy, not the notification own object', () => {
    const notification = makeNotification('n', { a: '1' });
    const data = pushDataOf(notification);
    data.a = 'changed';
    expect(notification.request?.content?.data).toEqual({ a: '1' });
  });

  it('falls back to the iOS payload without aps', () => {
    const notification = {
      request: { identifier: 'n', content: { data: {} }, trigger: { payload: { aps: { badge: 3 }, url: '/tasks', type: 'task' } } },
    };
    expect(pushDataOf(notification)).toEqual({ url: '/tasks', type: 'task' });
  });

  it('falls back to the Android remote message data', () => {
    const notification = { request: { identifier: 'n', trigger: { remoteMessage: { data: { route: '/m/tasks/5' } } } } };
    expect(pushDataOf(notification)).toEqual({ route: '/m/tasks/5' });
  });

  it('gives an empty object for nothing usable', () => {
    expect(pushDataOf(null)).toEqual({});
    expect(pushDataOf(undefined)).toEqual({});
    expect(pushDataOf({})).toEqual({});
    expect(pushDataOf({ request: { content: { data: 'text' }, trigger: 5 } })).toEqual({});
    expect(pushDataOf({ request: { content: { data: ['a'] } } })).toEqual({});
  });
});
