/**
 * What other parts of the app may import from the Notification module without loading its screens.
 *
 *   useInboxCounts()   the Inbox counts query (`['notification', 'counts']`, GET /inbox/counts) with the app icon badge following it;
 *                      the shell's tab badge and Home read it, and every Inbox section's count comes from it
 *   INBOX_COUNTS_KEY / UNREAD_COUNT_KEY / parseInboxCounts   its key, the unread entry of `counts`, and the reader of its answer
 *
 * This file imports no screen on purpose: a screen reaches the module registry, and the shell importing the registry's own list
 * through here would make a cycle.
 */
export { useInboxCounts } from './hooks/useInboxCounts';
export type { UseInboxCountsOptions } from './hooks/useInboxCounts';
export { INBOX_COUNTS_KEY, UNREAD_COUNT_KEY } from './keys';
export { parseInboxCounts } from './schemas';
