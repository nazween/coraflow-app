/**
 * The calls of events, part 2 (wave B plan 3.4). Every answer is checked with a zod schema and mapped before a screen sees it.
 *
 *   GET    /events?scope=manage&cursor=        EventItem[]   (part 1's `fetchEvents('manage', ...)`; a manager's rows carry public_url)
 *   GET    /events/staff-search?q=&limit=      Person[]      active staff whose name or staff ID contains q (limit 1 to 20)
 *   POST   /events                             201 EventDetail   individual or team
 *   PATCH  /events/{id}                        EventDetail       only the fields sent change
 *   DELETE /events/{id}                        204
 *   PATCH  /events/{id}/capacity               EventItem         {max_participants}, not below the people on the event
 *   POST   /events/{id}/broadcast              {queued, invites_created, whatsapp_sent, emails_queued}; 409 reason recently_sent
 *
 * The four writes of the first four rows go through the outbox (`create`, `update`, `delete`, `capacity`), so they are sent with
 * the entry's id as the Idempotency-Key, wait on the phone while it is offline and are never sent twice. The broadcast is
 * different on purpose: it reaches every member of staff and cannot be taken back, so it is never queued for later. It is sent
 * at once, with an Idempotency-Key made when the screen opened, and refused offline.
 */
import { api } from '@/lib/api';
import type { Person } from '@/features/workflow';
import type { EnqueueInput } from '@/lib/outbox';

import { EVENT_MODULE } from '../api';
import { parseBroadcastResult, parseStaff } from './schemas';
import type { BroadcastResult, CapacityBody, CreateEventBody, NotifyChannel, UpdateEventBody } from './types';

export { EVENT_MODULE, enqueue } from '../api';

/** The outbox kinds of this part, declared in the manifest next to part 1's. */
export const CREATE_KIND = 'create';
export const UPDATE_KIND = 'update';
export const DELETE_KIND = 'delete';
export const CAPACITY_KIND = 'capacity';

export const EVENTS_PATH = '/events';

/** How many people one search shows. The server takes 1 to 20. */
export const SEARCH_LIMIT = 20;

/** The path of one event. The id is a number, so nothing from a route can reach another path. */
export function eventPath(id: number): string {
  return `${EVENTS_PATH}/${Math.trunc(id)}`;
}

export function capacityPath(id: number): string {
  return `${eventPath(id)}/capacity`;
}

export function broadcastPath(id: number): string {
  return `${eventPath(id)}/broadcast`;
}

/** GET /events/staff-search: the people the team builder offers. An empty text lists the first of them. */
export async function searchStaff(query: string, signal?: AbortSignal): Promise<Person[]> {
  const result = await api.get<unknown>(`${EVENTS_PATH}/staff-search`, { query: { q: query.trim(), limit: SEARCH_LIMIT }, signal });
  return parseStaff(result.data);
}

/**
 * POST /events/{id}/broadcast. `idempotencyKey` is the key the screen made when it opened: a second try after a lost answer sends
 * the same key, and the server answers with the first result instead of telling everybody twice. Rejects with the API's error
 * (409 `conflict` with reason `recently_sent` when it was sent a moment ago).
 */
export async function broadcastEvent(id: number, channel: NotifyChannel, idempotencyKey: string, signal?: AbortSignal): Promise<BroadcastResult> {
  const result = await api.post<unknown>(broadcastPath(id), { channel }, { idempotencyKey, signal });
  return parseBroadcastResult(result.data);
}

/** The outbox entry of a new event. */
export function createEntry(body: CreateEventBody): EnqueueInput {
  return { module: EVENT_MODULE, kind: CREATE_KIND, method: 'POST', path: EVENTS_PATH, body };
}

/** The outbox entry of a change. */
export function updateEntry(id: number, body: UpdateEventBody): EnqueueInput {
  return { module: EVENT_MODULE, kind: UPDATE_KIND, method: 'PATCH', path: eventPath(id), body };
}

/** The outbox entry of a delete. */
export function deleteEntry(id: number): EnqueueInput {
  return { module: EVENT_MODULE, kind: DELETE_KIND, method: 'DELETE', path: eventPath(id) };
}

/** The outbox entry of a new number of places. */
export function capacityEntry(id: number, places: number): EnqueueInput {
  const body: CapacityBody = { max_participants: places };
  return { module: EVENT_MODULE, kind: CAPACITY_KIND, method: 'PATCH', path: capacityPath(id), body };
}
