/**
 * The calls of the activity module (part 1, wave B plan 3.5). Every answer is checked with a zod schema and mapped to the
 * shape the screens use before anything else sees it.
 *
 *   GET    /activities?from=&to=                  Activity[]   the days of a grid (at most 62 days), in start order
 *   GET    /activities?scope=upcoming|past&cursor=  Activity[]  cursor paged by start time
 *   GET    /activities/today                      Activity[]   what is on today
 *   GET    /activities/{id}                       Activity     with participants_count
 *   POST   /activities                            201 Activity
 *   PATCH  /activities/{id}                       Activity     the whole form
 *   DELETE /activities/{id}                       204
 *   POST   /activities/{id}/move                  Activity     {start, end?, all_day}; for an all-day activity `end` is the LAST day
 *
 * The four writes go through the outbox (`create`, `update`, `delete`, `move`), so they are sent with the entry's id as the
 * Idempotency-Key, wait on the phone while it is offline and are never sent twice.
 */
import { api, type ApiMeta, type CursorMeta } from '@/lib/api';
import { getOutbox, type EnqueueInput } from '@/lib/outbox';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { ACTIVITY_MODULE } from './keys';
import type { DayRange } from './month';
import { parseActivities, parseActivity } from './schemas';
import type { Activity, ActivityBody, ActivityScope, MoveBody } from './types';

/** The module id, the one name of the outbox and of every query key. */
export { ACTIVITY_MODULE };

/** The outbox kinds of this part, declared in the manifest. Part 2 adds its own (attendance). */
export const CREATE_KIND = 'create';
export const UPDATE_KIND = 'update';
export const DELETE_KIND = 'delete';
export const MOVE_KIND = 'move';

/** How many activities one page of the List tab holds. The server takes 1 to 100. */
export const PAGE_SIZE = 25;

export const BASE = '/activities';

/** The path of one activity. The id is a number, so nothing from a route can reach another path. */
export function activityPath(id: number): string {
  return `${BASE}/${Math.trunc(id)}`;
}

/** GET /activities?from=&to=: the activities of a range of days, for the dots and the day list. */
export async function fetchRange(range: DayRange, signal?: AbortSignal): Promise<{ data: Activity[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(BASE, { query: { from: range.from, to: range.to }, signal });
  return { data: parseActivities(result.data), meta: result.meta };
}

/** GET /activities/today. */
export async function fetchToday(signal?: AbortSignal): Promise<{ data: Activity[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(`${BASE}/today`, { signal });
  return { data: parseActivities(result.data), meta: result.meta };
}

/** GET /activities?scope=&cursor=: one page of the List tab. */
export async function fetchScopePage(
  scope: ActivityScope,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<ApiFetched<Activity[], CursorPageMeta>> {
  const result = await api.get<unknown, CursorMeta>(BASE, { query: { scope, cursor, limit: PAGE_SIZE }, signal });
  return { data: parseActivities(result.data), meta: { ...result.meta } };
}

/** GET /activities/{id}. Throws when the answer is not an activity, so the screen shows its error state. */
export async function fetchActivity(id: number, signal?: AbortSignal): Promise<{ data: Activity; meta: ApiMeta }> {
  const result = await api.get<unknown>(activityPath(id), { signal });
  const activity = parseActivity(result.data);
  if (!activity) throw new Error('The activity could not be read.');
  return { data: activity, meta: result.meta };
}

/** The outbox entry of a new activity. */
export function createEntry(body: ActivityBody): EnqueueInput {
  return { module: ACTIVITY_MODULE, kind: CREATE_KIND, method: 'POST', path: BASE, body };
}

/** The outbox entry of a change to the whole form. */
export function updateEntry(id: number, body: ActivityBody): EnqueueInput {
  return { module: ACTIVITY_MODULE, kind: UPDATE_KIND, method: 'PATCH', path: activityPath(id), body };
}

/** The outbox entry of a delete. */
export function deleteEntry(id: number): EnqueueInput {
  return { module: ACTIVITY_MODULE, kind: DELETE_KIND, method: 'DELETE', path: activityPath(id) };
}

/** The outbox entry of a move. */
export function moveEntry(id: number, body: MoveBody): EnqueueInput {
  return { module: ACTIVITY_MODULE, kind: MOVE_KIND, method: 'POST', path: `${activityPath(id)}/move`, body };
}

/** Saves an entry for sending. Rejects when the phone could not save it (no outbox yet, nobody signed in, a full disk). */
export async function enqueue(input: EnqueueInput): Promise<string> {
  const outbox = getOutbox();
  if (!outbox) throw new Error('The outbox is not ready.');
  return outbox.enqueue(input);
}
