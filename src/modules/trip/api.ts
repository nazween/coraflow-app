/**
 * The calls of the trip module (part 1, wave B plan 3.3). Every answer is checked with a zod schema and mapped to the shape the
 * screens use before anything else sees it.
 *
 *   GET    /trips?scope=upcoming&cursor=   Trip[]                    a cursor-paged list
 *   GET    /trips/{id}                     TripDetail                the trip with the people on it
 *   GET    /trips/{id}/participants        {staff, third_party, total, max}
 *   POST   /trips/{id}/join                Trip       (409 conflict: reason full, departed or closed)
 *   DELETE /trips/{id}/join                Trip       (409 conflict: reason not_joined)
 *
 * The two writes go through the outbox (`join` and `leave`), so they are sent with the entry's id as the Idempotency-Key, wait
 * on the phone while it is offline and are never sent twice.
 */
import { api, type ApiMeta, type CursorMeta } from '@/lib/api';
import { getOutbox, type EnqueueInput } from '@/lib/outbox';
import type { CursorPageMeta } from '@/lib/query';

import { parseParticipants, parseTripDetail, parseTrips } from './schemas';
import type { Trip, TripDetail, TripParticipants, TripScope } from './types';

/** The outbox kinds of this part, declared in the manifest. Part 2 adds its own. */
export const JOIN_KIND = 'join';
export const LEAVE_KIND = 'leave';

/** The path a join and a leave are both sent to (the method tells them apart). */
export function joinPath(id: number | string): string {
  return `/trips/${id}/join`;
}

/** One page of a list. A row the app cannot read is left out of the page. */
export async function fetchTrips(
  scope: TripScope,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: Trip[]; meta: CursorPageMeta }> {
  const result = await api.get<unknown, CursorMeta>('/trips', { query: { scope, cursor }, signal });
  return { data: parseTrips(result.data), meta: result.meta as CursorPageMeta };
}

/**
 * A trip id as the server gives them: a whole number above 0, or its digits. Anything else (a crafted deep link such as
 * `/m/trip/1%2F..%2Fme`) is never put into a path: the screens show "We can't find that trip" without asking the server.
 */
export function isTripId(id: number | string): boolean {
  return typeof id === 'number' ? Number.isSafeInteger(id) && id > 0 : /^\d+$/.test(id) && Number(id) > 0;
}

function checkedId(id: number | string): string {
  if (!isTripId(id)) throw new Error('That is not a trip.');
  return String(id);
}

/** One trip with the people on it. A trip that cannot be read is an error the screen shows as "Couldn't load". */
export async function fetchTrip(id: number | string, signal?: AbortSignal): Promise<{ data: TripDetail; meta: ApiMeta }> {
  const result = await api.get<unknown>(`/trips/${checkedId(id)}`, { signal });
  const trip = parseTripDetail(result.data);
  if (!trip) throw new Error('The trip could not be read.');
  return { data: trip, meta: result.meta };
}

/** Who is on a trip: staff with their departments, and guests. */
export async function fetchParticipants(id: number | string, signal?: AbortSignal): Promise<{ data: TripParticipants; meta: ApiMeta }> {
  const result = await api.get<unknown>(`/trips/${checkedId(id)}/participants`, { signal });
  return { data: parseParticipants(result.data), meta: result.meta };
}

/** The outbox entry of a join. */
export function joinEntry(id: number | string): EnqueueInput {
  return { module: 'trip', kind: JOIN_KIND, method: 'POST', path: joinPath(id) };
}

/** The outbox entry of a leave. */
export function leaveEntry(id: number | string): EnqueueInput {
  return { module: 'trip', kind: LEAVE_KIND, method: 'DELETE', path: joinPath(id) };
}

/** Saves an entry for sending. Rejects when the phone could not save it (no outbox yet, nobody signed in, a full disk). */
export async function enqueue(input: EnqueueInput): Promise<string> {
  const outbox = getOutbox();
  if (!outbox) throw new Error('The outbox is not ready.');
  return outbox.enqueue(input);
}
