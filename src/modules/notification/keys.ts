import { keys } from '@/lib/query';

/**
 * Query keys of the Notification module (wave A plan 3.3). Every key starts with `notification` (master plan 9.4):
 *
 *   ['notification', 'list']     the person's notifications, newest first, one infinite query (GET /notifications)
 *   ['notification', 'counts']   the Inbox counts: the unread number, the tab badge and the "Needs you" rows (GET /inbox/counts)
 *
 * The counts key is shared by the whole app (wave A plan 2.5): the shell's tab badge, Home's bell and every Inbox
 * section read the same cache entry, so there is one request for all of them. Other modules return it from their
 * own `onNotice` when something that waits on a person changes.
 */
export const notificationKeys = keys('notification');

export const NOTIFICATION_MODULE = 'notification';

/** The root of the list: it matches every filter of the list by prefix. */
export const NOTIFICATION_LIST_ROOT = ['notification', 'list'] as const;

/** The Inbox counts. */
export const INBOX_COUNTS_KEY = ['notification', 'counts'] as const;

/** The key of the unread number inside `InboxCounts.counts` (wave A plan 3.3). */
export const UNREAD_COUNT_KEY = 'notification.unread';

export const notificationListKey = () => notificationKeys.list();
export const inboxCountsKey = () => notificationKeys.counts();
