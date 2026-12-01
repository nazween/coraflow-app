/**
 * The calls of the Activity log module (wave D plan section 5.10). All three only read; nothing here writes, queues or
 * notifies. Every answer is checked by a zod mapper (`schemas.ts`) before a screen sees it.
 *
 *   GET /admin/activity-log?q=&cursor=&limit=   -> [{id, user_name, email, phone_number, status, role, action, at}]
 *   GET /admin/signin-log?q=&cursor=&limit=     -> [{id, name, staff_id, description, at}]
 *   GET /admin/activity-trail/{trip|event|attendance_sheet}/{id} -> {entries: [{at, at_label, text}]}
 *
 * The logs are cursor lists, newest row first, with meta {next_cursor, has_more}. The first two need `activity_log.access`
 * and the trail needs `activity_log.trail`; the server answers 403 to anyone else. Nothing here logs a row or a body: the
 * logs hold names, email addresses and phone numbers.
 */
import { api } from '@/lib/api';
import type { CursorPageMeta } from '@/lib/query';

import {
  parseSigninLog,
  parseTrail,
  parseUserLog,
  type SigninLogEntry,
  type TrailEntry,
  type UserLogEntry,
} from './schemas';
import type { TrailSubject } from './trail';

/** How many rows one page holds. */
export const LOG_PAGE_SIZE = 25;

/** The longest search text the server takes (it answers 422 above this). */
export const SEARCH_MAX_LENGTH = 100;

/** The `?query` of a log call: an empty search is left out, a long one is cut to what the server takes. */
export function logQuery(q: string, cursor?: string) {
  const text = q.trim().slice(0, SEARCH_MAX_LENGTH);
  return { q: text === '' ? undefined : text, cursor, limit: LOG_PAGE_SIZE };
}

export interface LogPage<T> {
  data: T[];
  meta: CursorPageMeta;
}

/** GET /admin/activity-log: one page of the user activity log. */
export async function fetchUserLogPage(q: string, cursor: string | undefined, signal?: AbortSignal): Promise<LogPage<UserLogEntry>> {
  const { data, meta } = await api.get<unknown, CursorPageMeta>('/admin/activity-log', { query: logQuery(q, cursor), signal });
  return { data: parseUserLog(data), meta };
}

/** GET /admin/signin-log: one page of the sign-in log. */
export async function fetchSigninLogPage(
  q: string,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<LogPage<SigninLogEntry>> {
  const { data, meta } = await api.get<unknown, CursorPageMeta>('/admin/signin-log', { query: logQuery(q, cursor), signal });
  return { data: parseSigninLog(data), meta };
}

/** GET /admin/activity-trail/{type}/{id}: the entries of one trail, in the order the server sent them (newest first). */
export async function fetchTrail(subject: TrailSubject, signal?: AbortSignal): Promise<TrailEntry[]> {
  const { data } = await api.get<unknown>(`/admin/activity-trail/${subject.type}/${subject.id}`, { signal });
  return parseTrail(data);
}
