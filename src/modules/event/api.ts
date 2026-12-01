/**
 * The calls of the event module (part 1, wave B plan 3.4). Every answer is checked with a zod schema and mapped to the shape the
 * screens use before anything else sees it.
 *
 *   GET    /events?scope=upcoming|history&cursor=      EventItem[]             a cursor-paged list
 *   GET    /events/{id}                                EventDetail             the event, with its teams for a team event
 *   GET    /events/{id}/teams                          EventTeam[]
 *   GET    /events/{id}/participants                   {mode, participants | teams, total}
 *   POST   /events/{id}/join                           EventItem   (409 conflict: reason team_event, ended, closed or full)
 *   DELETE /events/{id}/join                           EventItem   (409 conflict: reason not_joined or leader_cannot_leave)
 *   POST   /events/{id}/teams/{teamId}/join            EventDetail (409 conflict: reason not_team_event, teams_final, ended,
 *                                                                   closed, full or team_full)
 *
 * The three writes go through the outbox (`join`, `leave` and `team_join`), so they are sent with the entry's id as the
 * Idempotency-Key, wait on the phone while it is offline and are never sent twice.
 */
import { api, type ApiMeta, type CursorMeta } from '@/lib/api';
import { getOutbox, type EnqueueInput } from '@/lib/outbox';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { parseEventDetail, parseEvents, parseParticipants, parseTeams } from './schemas';
import type { EventDetail, EventItem, EventScope, EventTeam, Participants } from './types';

/** The module id, the one name of the outbox and of every query key. */
export const EVENT_MODULE = 'event';

/** The outbox kinds of this part, declared in the manifest. Part 2 adds its own. */
export const JOIN_KIND = 'join';
export const LEAVE_KIND = 'leave';
export const TEAM_JOIN_KIND = 'team_join';

/** The path a join and a leave are both sent to (the method tells them apart). */
export function joinPath(id: number | string): string {
  return `/events/${id}/join`;
}

/** The path of joining one team of a team event. */
export function teamJoinPath(id: number | string, teamId: number | string): string {
  return `/events/${id}/teams/${teamId}/join`;
}

/** One page of a list. A row the app cannot read is left out of the page. */
export async function fetchEvents(
  scope: EventScope,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<ApiFetched<EventItem[], CursorPageMeta>> {
  const result = await api.get<unknown, CursorMeta>('/events', { query: { scope, cursor }, signal });
  return { data: parseEvents(result.data), meta: { ...result.meta } };
}

/** One event. An event that cannot be read is an error the screen shows as "Couldn't load". */
export async function fetchEvent(id: number | string, signal?: AbortSignal): Promise<{ data: EventDetail; meta: ApiMeta }> {
  const result = await api.get<unknown>(`/events/${id}`, { signal });
  const event = parseEventDetail(result.data);
  if (!event) throw new Error('The event could not be read.');
  return { data: event, meta: result.meta };
}

/** The team cards of an event. An individual event has none. */
export async function fetchTeams(id: number | string, signal?: AbortSignal): Promise<{ data: EventTeam[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(`/events/${id}/teams`, { signal });
  return { data: parseTeams(result.data), meta: result.meta };
}

/** Who is on an event: a flat list with the join times, or the teams with their members. */
export async function fetchParticipants(id: number | string, signal?: AbortSignal): Promise<{ data: Participants; meta: ApiMeta }> {
  const result = await api.get<unknown>(`/events/${id}/participants`, { signal });
  return { data: parseParticipants(result.data), meta: result.meta };
}

/** The outbox entry of a join. */
export function joinEntry(id: number | string): EnqueueInput {
  return { module: EVENT_MODULE, kind: JOIN_KIND, method: 'POST', path: joinPath(id) };
}

/** The outbox entry of a leave. */
export function leaveEntry(id: number | string): EnqueueInput {
  return { module: EVENT_MODULE, kind: LEAVE_KIND, method: 'DELETE', path: joinPath(id) };
}

/** The outbox entry of choosing a team. */
export function teamJoinEntry(id: number | string, teamId: number | string): EnqueueInput {
  return { module: EVENT_MODULE, kind: TEAM_JOIN_KIND, method: 'POST', path: teamJoinPath(id, teamId) };
}

/** Saves an entry for sending. Rejects when the phone could not save it (no outbox yet, nobody signed in, a full disk). */
export async function enqueue(input: EnqueueInput): Promise<string> {
  const outbox = getOutbox();
  if (!outbox) throw new Error('The outbox is not ready.');
  return outbox.enqueue(input);
}
