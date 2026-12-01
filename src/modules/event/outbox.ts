/**
 * Join, leave and choose a team (EVT-03 to EVT-06): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The event changes at once, in every cached list and in its detail: the person is counted (or not), one place goes (or
 *      comes back), the buttons swap, and the person shows on the participants list or on the team's card. The cache as it was
 *      is kept by entry id.
 *   2. The write is saved in the outbox (`join`: POST /events/{id}/join, `leave`: DELETE /events/{id}/join, `team_join`:
 *      POST /events/{id}/teams/{teamId}/join). The outbox sends it with its own id as the Idempotency-Key, so a lost answer never
 *      joins twice; a write made without a connection waits on the phone and the screens show it as "Waiting to send".
 *   3. When the server accepted it, the event it answered with is written into the cache. When it refused for good (a 409 `full`,
 *      `ended`, `closed`, `teams_final`, `team_full` or `leader_cannot_leave`, a 403, a 404), the cache goes back to what it was
 *      and a toast says why, in the server's own sentence. Whatever the answer, the module's queries are then marked stale, so
 *      every screen ends up with what the server holds.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindEventClient`). After a restart that has not mounted an event screen yet, a refusal changes nothing on screen and the
 * next read of a list corrects it.
 *
 * Nothing here keeps or logs a name: only ids, counts and the server's own sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';
import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { haptic, toast } from '@/ui';

import { JOIN_KIND, LEAVE_KIND, TEAM_JOIN_KIND, enqueue, joinEntry, leaveEntry, teamJoinEntry } from './api';
import { applyMembership, applyTeamJoin, putDetail, putEvent, restoreSnapshot, snapshotOf, type EventSnapshot } from './cache';
import { refusalSentence } from './format';
import { afterWriteKeys } from './keys';
import { parseEvent, parseEventDetail } from './schemas';
import type { EventItem, EventTeam } from './types';

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";
/** Said when the server refused for a reason the app has no words for and sent no sentence of its own. */
export const REFUSED_FALLBACK = "That didn't go through. Try again.";

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindEventClient`). */
export function bindEventClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindEventClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindEventClient(client);
  }, [client]);
  return client;
}

interface Saved {
  id: number;
  snapshot: EventSnapshot;
}

/** What each pending write changed, by entry id: where a refusal puts it back. */
const snapshots = new Map<string, Saved>();

/** Forgets everything the handlers hold. For the tests. */
export function resetOutboxState(): void {
  snapshots.clear();
  boundClient = null;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('event.outbox', () => {
  snapshots.clear();
});

/** The event id an entry is about, from its path (`/events/12/join` or `/events/12/teams/3/join`). */
export function eventIdOf(entry: Pick<OutboxEntry, 'path'>): number | null {
  const match = /^\/events\/(\d+)\/(?:join|teams\/\d+\/join)$/.exec(entry.path);
  return match ? Number(match[1]) : null;
}

function refresh(client: QueryClient, id: number | null): void {
  void invalidateForNotice(client, afterWriteKeys(id ?? undefined));
}

/** A dead entry is not kept: the toast told the person, and nothing is left to retry. */
function forget(entry: OutboxEntry): void {
  void getOutbox()
    ?.dismiss(entry.id)
    .catch(() => undefined);
}

/** The server's own sentence when it sent one, else the app's words for the reason, else a plain fallback. */
export function sentenceOf(error: Pick<OutboxError, 'message' | 'reason'>): string {
  const own = error.message?.trim();
  return own ? own : (refusalSentence(error.reason) ?? REFUSED_FALLBACK);
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

function accepted(entry: OutboxEntry, data: unknown, withTeams: boolean): void {
  snapshots.delete(entry.id);
  const client = boundClient;
  if (!client) return;
  if (withTeams) {
    const detail = parseEventDetail(data);
    if (detail) putDetail(client, detail);
  } else {
    const event = parseEvent(data);
    if (event) putEvent(client, event);
  }
  refresh(client, eventIdOf(entry));
}

function refused(entry: OutboxEntry, error: OutboxError, keepOptimistic: boolean): void {
  const saved = snapshots.get(entry.id);
  snapshots.delete(entry.id);
  const client = boundClient;
  if (client) {
    if (saved && !keepOptimistic) restoreSnapshot(client, saved.id, saved.snapshot);
    refresh(client, saved?.id ?? eventIdOf(entry));
  }
  toast({ message: sentenceOf(error), tone: keepOptimistic ? 'info' : 'danger' });
  forget(entry);
}

export const joinHandler: OutboxHandler = {
  onDone: (entry, data) => accepted(entry, data, false),
  onRejected: (entry, error) => refused(entry, error, false),
};

export const leaveHandler: OutboxHandler = {
  onDone: (entry, data) => accepted(entry, data, false),
  // "Not on this event" is what the person wanted: nothing is put back, the event is read again and says so.
  onRejected: (entry, error) => refused(entry, error, error.reason === 'not_joined'),
};

export const teamJoinHandler: OutboxHandler = {
  onDone: (entry, data) => accepted(entry, data, true),
  onRejected: (entry, error) => refused(entry, error, false),
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

export interface MembershipRequest {
  /** The screen's query client. It is kept for the outbox handlers. */
  client: QueryClient;
  /** The event the button was pressed on. */
  event: EventItem;
  /** True to join, false to leave. */
  joined: boolean;
  /** The signed-in person: they are added to (or taken off) the participants and the teams at once. */
  person: Person | null;
}

/**
 * Joins or leaves an individual event, or leaves a team event. The event changes on screen before this returns; the write
 * follows through the outbox. A join plays the success haptic. Answers the outbox entry's id, or null when nothing could be saved
 * (the event is put back and a toast says so). Never rejects.
 */
export async function requestMembership({ client, event, joined, person }: MembershipRequest): Promise<string | null> {
  bindEventClient(client);
  const before = snapshotOf(client, event);
  applyMembership(client, event.id, joined, person);
  if (joined) haptic('success');
  try {
    const entryId = await enqueue(joined ? joinEntry(event.id) : leaveEntry(event.id));
    snapshots.set(entryId, { id: event.id, snapshot: before });
    return entryId;
  } catch {
    restoreSnapshot(client, event.id, before);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

export interface TeamJoinRequest {
  client: QueryClient;
  event: EventItem;
  team: Pick<EventTeam, 'id'>;
  person: Person | null;
}

/** Chooses a team of a team event. The same promise as `requestMembership`: at once on screen, then through the outbox. */
export async function requestTeamJoin({ client, event, team, person }: TeamJoinRequest): Promise<string | null> {
  bindEventClient(client);
  const before = snapshotOf(client, event);
  applyTeamJoin(client, event.id, team.id, person);
  haptic('success');
  try {
    const entryId = await enqueue(teamJoinEntry(event.id, team.id));
    snapshots.set(entryId, { id: event.id, snapshot: before });
    return entryId;
  } catch {
    restoreSnapshot(client, event.id, before);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** The manifest's `outbox` map for this part. Part 2 adds the kinds of its own writes. */
export const eventOutbox: Record<string, OutboxHandler> = {
  [JOIN_KIND]: joinHandler,
  [LEAVE_KIND]: leaveHandler,
  [TEAM_JOIN_KIND]: teamJoinHandler,
};
