/**
 * The manifest of the Notification module as the registry sees it, and the small pure pieces: the icon by type, the day groups,
 * the parsing of the server's answers, and where a revealed row is scrolled to.
 */
import { createRegistry, defineModule } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import { DEFAULT_TYPE_ICON, typeIcon } from '../components/typeIcon';
import { groupKeyOf, groupNotifications } from '../grouping';
import notification from '../module';
import { idOfReadPath, readPath } from '../api';
import { inboxCountsSchema, parseInboxCounts, parseNotification, parseNotifications, parsePageMeta, unreadOf } from '../schemas';
import { revealTarget } from '../screens/scroll';
import { NOW, minutesBefore, row } from '../testing/server';
import { notificationLabel } from '../components/NotificationRow';

const sections = (caps: string[], ...extra: ReturnType<typeof defineModule>[]) =>
  createRegistry([notification, ...extra], { strict: true }).inboxSections(caps);

describe('the manifest', () => {
  const registry = createRegistry([notification], { strict: true });

  it('passes the registry\'s checks and is the module of the Inbox tab', () => {
    expect(notification.id).toBe('notification');
    expect(notification.entry).toBe('/(tabs)/inbox');
    expect(notification.tab?.slot).toBe('inbox');
    expect(registry.tabComponent('inbox')).toBe(notification.tab?.component);
    expect(registry.issues).toEqual([]);
  });

  it('has no launcher tile: its menu key is never granted', () => {
    expect(notification.menuCap).toBe('notification.menu');
    expect(registry.visibleModules(['notification.access', 'notification.menu'])).toHaveLength(1);
    expect(registry.visibleModules(['notification.access'])).toEqual([]);
  });

  it('declares the Notifications section for notification.access, counting the unread number', () => {
    expect(notification.inbox).toMatchObject({ title: 'Notifications', cap: 'notification.access' });
    expect(sections([])).toEqual([]);

    const [section] = sections(['notification.access']);
    expect(section).toMatchObject({ module: 'notification', title: 'Notifications' });
    expect(section.count({ counts: { 'notification.unread': 4, 'exit_pass.pending': 9 }, badge: 13, rows: [] })).toBe(4);
    expect(section.count({ counts: {}, badge: 0, rows: [] })).toBe(0);
    expect(section.count({ counts: { 'notification.unread': -2 }, badge: 0, rows: [] })).toBe(0);
  });

  it('sorts last among the Inbox sections, whatever group the other modules are in', () => {
    const inbox = (id: string, group: 'everyday' | 'operations' | 'people' | 'admin', order: number) =>
      defineModule({
        id,
        title: id,
        icon: 'tasks',
        group,
        order,
        entry: `/m/${id}`,
        menuCap: `${id}.menu`,
        inbox: { title: id, cap: `${id}.access`, count: () => 1, component: () => null },
      });
    const modules = [inbox('exit_pass', 'everyday', 20), inbox('task', 'operations', 60), inbox('buggy', 'everyday', 40), inbox('guest', 'people', 5)];

    const names = sections(['notification.access', 'exit_pass.access', 'task.access', 'buggy.access', 'guest.access'], ...modules).map((section) => section.module);

    expect(names).toEqual(['exit_pass', 'buggy', 'task', 'guest', 'notification']);
  });

  it('opens the Inbox for the web path /notifications', () => {
    expect(registry.resolveWebUrl('/notifications')).toBe('/(tabs)/inbox');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/notifications')).toBe('/(tabs)/inbox');
  });

  it('refreshes the list and the counts for any notice of its own', () => {
    const keys = registry.noticeKeys({ module: 'notification', entity: 'item', id: 12, action: 'created', version: 5 });
    expect(keys).toEqual([
      ['notification', 'list'],
      ['notification', 'counts'],
    ]);
    expect(registry.noticeKeys({ module: 'notification', entity: 'item', id: null, action: 'read', version: 6 })).toEqual(keys);
  });

  it('declares the outbox handlers read and read_all, with a refusal callback each', () => {
    expect(Object.keys(notification.outbox ?? {}).sort()).toEqual(['read', 'read_all']);
    expect(registry.outboxHandler('notification', 'read')?.onRejected).toBeInstanceOf(Function);
    expect(registry.outboxHandler('notification', 'read_all')?.onRejected).toBeInstanceOf(Function);
    expect(registry.outboxHandler('notification', 'unknown')).toBeUndefined();
  });

  it('is kept on disk (the first page works offline)', () => {
    expect(notification.persist).not.toBe(false);
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('lives beside other modules without clashing', () => {
    expect(() => createRegistry([notification, fakeManifest('home'), fakeManifest('feed')], { strict: true })).not.toThrow();
  });
});

describe('the icon of a notification', () => {
  it.each([
    ['exit_pass_approved', 'exit'],
    ['exit_pass', 'exit'],
    ['gate_pass', 'gate'],
    ['task_assigned', 'tasks'],
    ['feed_post', 'feed'],
    ['feed_announcement', 'feed'],
    ['event_created', 'ticket'],
    ['trip_cancelled', 'boat'],
    ['buggy_assigned', 'buggy'],
    ['wifi_code_ready', 'wifi'],
    ['housekeeping_log_reminder', 'hk'],
    ['accommodation_room_change', 'bed'],
    ['city_ledger_alert', 'book'],
    ['service_charge_posted', 'coins'],
    ['attendance_sent_back', 'calcheck'],
    ['Exit-Pass_Approved', 'exit'],
  ])('%s gets %s', (type, icon) => {
    expect(typeIcon(type)).toBe(icon);
  });

  it('falls back to the bell for an empty, missing or unknown type, and for a word that only starts like a family', () => {
    for (const type of ['', '   ', null, undefined, 'something_new', 'feedback_received', 'tripod_booked', 'taskforce', 'hkx']) {
      expect(typeIcon(type)).toBe(DEFAULT_TYPE_ICON);
    }
    expect(DEFAULT_TYPE_ICON).toBe('bell');
  });
});

describe('the day groups', () => {
  // 23 Nov 2026, 09:00 in the Maldives (UTC+5).
  it('go by the Maldives calendar day, not the phone\'s or UTC', () => {
    expect(groupKeyOf('2026-11-22T19:00:00Z', NOW)).toBe('Today'); // 00:00 on the 23rd in the Maldives, the 22nd in UTC
    expect(groupKeyOf('2026-11-22T18:59:00Z', NOW)).toBe('Yesterday'); // 23:59 on the 22nd in the Maldives
    expect(groupKeyOf('2026-11-21T19:00:00Z', NOW)).toBe('Yesterday'); // 00:00 on the 22nd
    expect(groupKeyOf('2026-11-21T18:59:00Z', NOW)).toBe('Earlier');
    expect(groupKeyOf('2025-01-02T10:00:00Z', NOW)).toBe('Earlier');
  });

  it('put an unreadable time under Earlier and a time a little in the future under Today', () => {
    expect(groupKeyOf('not a date', NOW)).toBe('Earlier');
    expect(groupKeyOf('2026-11-23T04:05:00Z', NOW)).toBe('Today');
    expect(groupKeyOf('2026-11-24T10:00:00Z', NOW)).toBe('Today');
  });

  it('split a list into Today, Yesterday and Earlier in that order, keep each group\'s order, and leave out an empty group', () => {
    const items = [
      row({ id: 1, created_at: minutesBefore(5) }),
      row({ id: 2, created_at: '2026-11-22T10:00:00Z' }),
      row({ id: 3, created_at: minutesBefore(30) }),
      row({ id: 4, created_at: '2026-10-01T10:00:00Z' }),
    ].map((entry) => parseNotification(entry)!);

    const groups = groupNotifications(items, NOW);
    expect(groups.map((group) => [group.title, group.items.map((item) => item.id)])).toEqual([
      ['Today', [1, 3]],
      ['Yesterday', [2]],
      ['Earlier', [4]],
    ]);
    expect(groupNotifications(items.slice(0, 1), NOW).map((group) => group.title)).toEqual(['Today']);
    expect(groupNotifications([], NOW)).toEqual([]);
  });
});

describe('what the server sends', () => {
  it('turns a row into a notification and drops one that cannot be drawn', () => {
    const good = row({ id: 5, type: 'feed_post', title: ' A post ', message: ' Hello ', read_at: null });
    expect(parseNotification(good)).toEqual({
      id: 5,
      type: 'feed_post',
      title: 'A post',
      message: 'Hello',
      data: {},
      readAt: null,
      createdAt: good.created_at,
      url: '/notifications',
      route: null,
    });

    expect(parseNotification({ ...good, id: 'x' })).toBeNull();
    expect(parseNotification({ ...good, id: 0 })).toBeNull();
    expect(parseNotification({ ...good, title: undefined })).toBeNull();
    expect(parseNotification({ ...good, created_at: undefined })).toBeNull();
    expect(parseNotification(null)).toBeNull();
    expect(parseNotification({ ...good, title: '  ' })?.title).toBe('Notification');
    expect(parseNotification({ ...good, message: '' })?.message).toBeNull();
    expect(parseNotification({ ...good, data: null })?.data).toBeNull();
  });

  it('keeps the good rows of a page, once each', () => {
    const list = parseNotifications([row({ id: 1 }), { junk: true }, row({ id: 2 }), row({ id: 1 }), 'text']);
    expect(list.map((item) => item.id)).toEqual([1, 2]);
    expect(parseNotifications(null)).toEqual([]);
    expect(parseNotifications({})).toEqual([]);
  });

  it('reads the paging meta and the unread number', () => {
    expect(parsePageMeta({ next_cursor: 'abc', has_more: true, unread_count: 7.9 })).toEqual({ next_cursor: 'abc', has_more: true, unread_count: 7 });
    expect(parsePageMeta({ next_cursor: null, has_more: false, unread_count: -3 })).toEqual({ next_cursor: null, has_more: false, unread_count: 0 });
    expect(parsePageMeta({ unread_count: 'many' })).toEqual({});
    expect(parsePageMeta(undefined)).toEqual({});
  });

  it('reads the Inbox counts, whole numbers only, and tolerates a bad answer', () => {
    const answer = {
      counts: { 'notification.unread': 3, 'exit_pass.pending': 2.7, 'task.open': -1, junk: 'x' },
      badge: 5,
      rows: [
        { title: 'Two passes', subtitle: null, icon: 'exit', module: 'exit_pass', route: '/m/exit_pass/pending', key: 'exit_pass.pending', count: 2 },
        { nope: true },
      ],
    };
    expect(parseInboxCounts(answer)).toEqual({
      counts: { 'notification.unread': 3, 'exit_pass.pending': 2, 'task.open': 0, junk: 0 },
      badge: 5,
      rows: [{ title: 'Two passes', subtitle: null, icon: 'exit', module: 'exit_pass', route: '/m/exit_pass/pending', key: 'exit_pass.pending', count: 2 }],
    });
    for (const bad of [null, undefined, 'text', 4, [], {}]) {
      expect(parseInboxCounts(bad)).toEqual({ counts: {}, badge: 0, rows: [] });
    }
    expect(unreadOf(parseInboxCounts(answer), 'notification.unread')).toBe(3);
    expect(unreadOf(parseInboxCounts({ counts: {}, badge: 0, rows: [] }), 'notification.unread')).toBe(0);
    expect(unreadOf(undefined, 'notification.unread')).toBeUndefined();
  });

  it('has a strict schema for the answer of GET /inbox/counts', () => {
    expect(inboxCountsSchema.safeParse({ counts: { 'notification.unread': 1 }, badge: 1, rows: [] }).success).toBe(true);
    expect(inboxCountsSchema.safeParse({ counts: { 'notification.unread': 'one' }, badge: 1, rows: [] }).success).toBe(false);
    expect(inboxCountsSchema.safeParse({ counts: {}, rows: [] }).success).toBe(false);
  });

  it('builds the read path and reads the id back, and nothing else', () => {
    expect(readPath(42)).toBe('/notifications/42/read');
    expect(idOfReadPath('/notifications/42/read')).toBe(42);
    expect(idOfReadPath('/notifications/read-all')).toBeNull();
    expect(idOfReadPath('/notifications/0/read')).toBeNull();
    expect(idOfReadPath('/notifications/42/read/extra')).toBeNull();
  });
});

describe('the spoken label of a row', () => {
  it('says the title, the message and the time, and "Unread" last for a row that has not been read', () => {
    const unread = parseNotification(row({ id: 1, title: 'Pass approved', message: 'HR approved it.', created_at: minutesBefore(12) }))!;
    expect(notificationLabel(unread, NOW)).toBe('Pass approved, HR approved it., 12 min ago, Unread');

    const read = { ...unread, readAt: minutesBefore(1), message: null };
    expect(notificationLabel(read, NOW)).toBe('Pass approved, 12 min ago');
  });
});

describe('where a row is scrolled to', () => {
  const view = { viewTop: 100, viewBottom: 800, scrollY: 400 };

  it('stays where it is when the row is whole in view', () => {
    expect(revealTarget({ ...view, rowTop: 300, rowHeight: 80 })).toBeNull();
    expect(revealTarget({ ...view, rowTop: 100, rowHeight: 80 })).toBeNull();
    expect(revealTarget({ ...view, rowTop: 720, rowHeight: 80 })).toBeNull();
  });

  it('puts a row below the screen 12 pt under the bar, and one above it the same', () => {
    expect(revealTarget({ ...view, rowTop: 900, rowHeight: 80 })).toBe(400 + 800 - 12);
    expect(revealTarget({ ...view, rowTop: 60, rowHeight: 80 })).toBe(400 - 40 - 12);
    expect(revealTarget({ ...view, rowTop: 790, rowHeight: 80 })).toBe(400 + 690 - 12);
  });

  it('never scrolls above the top of the content, and ignores a measure that is not a number', () => {
    expect(revealTarget({ ...view, rowTop: -500, rowHeight: 80 })).toBe(0);
    expect(revealTarget({ ...view, rowTop: Number.NaN, rowHeight: 80 })).toBeNull();
  });
});
