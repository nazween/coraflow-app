/**
 * The calls of the Notification module (wave A plan 3.3). Every answer is checked with a zod schema before a screen sees it.
 *
 *   GET  /notifications?cursor&limit   25 a page, newest first; meta {next_cursor, has_more, unread_count}
 *   GET  /inbox/counts                 {counts, badge, rows}; cached 5 s on the server
 *   POST /notifications/{id}/read      204; 404 for an unknown id or another person's row      (outbox kind `read`)
 *   POST /notifications/read-all       200 {updated}                                           (outbox kind `read_all`)
 *
 * The two writes are never called from here: they go through the outbox (`outbox.ts`), which sends them with the entry's
 * id as the Idempotency-Key and keeps them when the phone is offline. Their paths are built here so there is one place.
 */
import { api, type ApiMeta, type ApiResult } from '@/lib/api';

import { parseNotifications, parsePageMeta, type NotificationItem, type NotificationPageMeta } from './schemas';

/** How many notifications one page asks for (wave A plan 3.3). */
export const NOTIFICATIONS_PAGE_SIZE = 25;

/** Outbox kinds, declared in the manifest. */
export const READ_KIND = 'read';
export const READ_ALL_KIND = 'read_all';

export const READ_ALL_PATH = '/notifications/read-all';

export function readPath(id: number): string {
  return `/notifications/${id}/read`;
}

/** The id inside a read path, or null when the path is not one. */
export function idOfReadPath(path: string): number | null {
  const match = /^\/notifications\/([1-9][0-9]{0,15})\/read$/.exec(path);
  return match ? Number(match[1]) : null;
}

export interface NotificationPage {
  data: NotificationItem[];
  meta: NotificationPageMeta;
}

/** One page of the list. `cursor` is undefined for the first page. */
export async function getNotifications(cursor: string | undefined, signal?: AbortSignal): Promise<NotificationPage> {
  const answer: ApiResult<unknown, ApiMeta> = await api.get<unknown>('/notifications', {
    query: { cursor, limit: NOTIFICATIONS_PAGE_SIZE },
    signal,
  });
  return { data: parseNotifications(answer.data), meta: parsePageMeta(answer.meta) };
}

/**
 * The Inbox counts, as the server sent them: `{counts, badge, rows}`. The answer goes into the cache untouched, because the
 * shell's tab badge and Home read the same cache entry with readers of their own and keep the rows whole; every reader turns it
 * into `InboxCounts` with `parseInboxCounts` (see `useInboxCounts`).
 */
export async function getInboxCounts(signal?: AbortSignal): Promise<ApiResult<unknown, ApiMeta>> {
  return api.get<unknown>('/inbox/counts', { signal });
}
