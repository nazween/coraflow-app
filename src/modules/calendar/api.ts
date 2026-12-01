/**
 * The calls of the calendar module (wave B plan 3.8). Every answer is checked with a zod schema and mapped to the shape the
 * screens use before anything else sees it.
 *
 *   GET    /calendar?from=&to=     CalendarEntry[]   the entries that overlap the days (at most 92 days), oldest start first;
 *                                                    with no parameters, last month to next month
 *   POST   /calendar               201 CalendarEntry {title, description, location, starts_at, ends_at, color}
 *   PATCH  /calendar/{id}          CalendarEntry     only the fields that were changed
 *   DELETE /calendar/{id}          204
 *
 * The three writes go through the outbox (`create`, `update`, `delete`), so they are sent with the entry's id as the
 * Idempotency-Key, wait on the phone while it is offline and are never sent twice.
 */
import { api, type ApiMeta } from '@/lib/api';
import { getOutbox, type EnqueueInput } from '@/lib/outbox';

import { CALENDAR_MODULE } from './keys';
import type { DayRange } from './month';
import { parseEntries } from './schemas';
import type { CalendarEntry, EntryBody, EntryPatch } from './types';

/** The module id, the one name of the outbox and of every query key. */
export { CALENDAR_MODULE };

/** The outbox kinds, declared in the manifest. */
export const CREATE_KIND = 'create';
export const UPDATE_KIND = 'update';
export const DELETE_KIND = 'delete';

export const BASE = '/calendar';

/** The path of one entry. The id is a number, so nothing from a route can reach another path. */
export function entryPath(id: number): string {
  return `${BASE}/${Math.trunc(id)}`;
}

/** GET /calendar?from=&to=: the entries of a range of days, for the dots and the day list. */
export async function fetchRange(range: DayRange, signal?: AbortSignal): Promise<{ data: CalendarEntry[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(BASE, { query: { from: range.from, to: range.to }, signal });
  return { data: parseEntries(result.data), meta: result.meta };
}

/** GET /calendar with no range: the server's own default, last month to next month. */
export async function fetchAround(signal?: AbortSignal): Promise<{ data: CalendarEntry[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(BASE, { signal });
  return { data: parseEntries(result.data), meta: result.meta };
}

/** The outbox entry of a new calendar entry. */
export function createEntry(body: EntryBody): EnqueueInput {
  return { module: CALENDAR_MODULE, kind: CREATE_KIND, method: 'POST', path: BASE, body };
}

/** The outbox entry of a change: the fields that were changed. */
export function updateEntry(id: number, body: EntryPatch): EnqueueInput {
  return { module: CALENDAR_MODULE, kind: UPDATE_KIND, method: 'PATCH', path: entryPath(id), body };
}

/** The outbox entry of a delete. */
export function deleteEntry(id: number): EnqueueInput {
  return { module: CALENDAR_MODULE, kind: DELETE_KIND, method: 'DELETE', path: entryPath(id) };
}

/** Saves an entry for sending. Rejects when the phone could not save it (no outbox yet, nobody signed in, a full disk). */
export async function enqueue(input: EnqueueInput): Promise<string> {
  const outbox = getOutbox();
  if (!outbox) throw new Error('The outbox is not ready.');
  return outbox.enqueue(input);
}
