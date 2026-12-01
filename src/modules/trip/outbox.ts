/**
 * Join and leave (TRIP-03, TRIP-04): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The trip changes at once, in every cached list and in its detail: the person is counted (or not), one seat goes (or comes
 *      back), the Join and Leave buttons swap, and the person shows in the people preview. The numbers as they were are kept by
 *      entry id.
 *   2. The write is saved in the outbox (`join`: POST /trips/{id}/join, `leave`: DELETE /trips/{id}/join). The outbox sends it
 *      with its own id as the Idempotency-Key, so a lost answer never joins twice (the server would send a second WhatsApp
 *      message); a write made without a connection waits on the phone and the screens show it as "Waiting to send".
 *   3. When the server accepted it, the trip it answered with is written into the cache. When it refused for good (a 409 `full`,
 *      `departed` or `closed`, a 403, a 404), the numbers go back to what they were and a toast says why in plain words. Whatever
 *      the answer, the module's queries are then marked stale, so every screen ends up with what the server holds.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindTripClient`). After a restart that has not mounted a trip screen yet, a refusal changes nothing on screen and the next
 * read of a list corrects it.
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

import { JOIN_KIND, LEAVE_KIND, enqueue, joinEntry, leaveEntry } from './api';
import { applyMembership, numbersOf, putTrip, restoreNumbers, type TripNumbers } from './cache';
import { refusalSentence } from './format';
import { afterWriteKeys } from './keys';
import { parseTrip } from './schemas';
import type { Trip } from './types';

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";
/** Said when the server refused for a reason the app has no words for and sent no sentence of its own. */
export const REFUSED_FALLBACK = "That didn't go through. Try again.";

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindTripClient`). */
export function bindTripClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindTripClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindTripClient(client);
  }, [client]);
  return client;
}

interface Saved {
  id: number;
  numbers: TripNumbers;
}

/** What each pending join and leave changed, by entry id: where a refusal puts it back. */
const snapshots = new Map<string, Saved>();

/**
 * The trips whose join was refused while a leave may still be queued behind it. That leave then comes back "not on this trip",
 * which the person already knows from the first toast, so it is not said again.
 */
const refusedJoins = new Set<number>();

/** Forgets everything the handlers hold. For the tests. */
export function resetOutboxState(): void {
  snapshots.clear();
  refusedJoins.clear();
  boundClient = null;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('trip.outbox', () => {
  snapshots.clear();
  refusedJoins.clear();
});

/** The trip id an entry is about, from its path (`/trips/12/join`). */
export function tripIdOf(entry: Pick<OutboxEntry, 'path'>): number | null {
  const match = /^\/trips\/(\d+)\/join$/.exec(entry.path);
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

function sentenceOf(error: OutboxError): string {
  return refusalSentence(error.reason) ?? (error.message?.trim() || REFUSED_FALLBACK);
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

function accepted(entry: OutboxEntry, data: unknown): void {
  snapshots.delete(entry.id);
  const tripId = tripIdOf(entry);
  if (tripId !== null) refusedJoins.delete(tripId);
  const client = boundClient;
  if (!client) return;
  const trip = parseTrip(data);
  if (trip) putTrip(client, trip);
  refresh(client, tripIdOf(entry));
}

function refused(entry: OutboxEntry, error: OutboxError, keepOptimistic: boolean, quiet = false): void {
  const saved = snapshots.get(entry.id);
  snapshots.delete(entry.id);
  const client = boundClient;
  if (client) {
    if (saved && !keepOptimistic) restoreNumbers(client, saved.id, saved.numbers);
    refresh(client, saved?.id ?? tripIdOf(entry));
  }
  if (!quiet) toast({ message: sentenceOf(error), tone: keepOptimistic ? 'info' : 'danger' });
  forget(entry);
}

export const joinHandler: OutboxHandler = {
  onDone: accepted,
  onRejected: (entry, error) => {
    const tripId = snapshots.get(entry.id)?.id ?? tripIdOf(entry);
    if (tripId !== null) refusedJoins.add(tripId);
    refused(entry, error, false);
  },
};

export const leaveHandler: OutboxHandler = {
  onDone: accepted,
  // "Not on this trip" is what the person wanted: nothing is put back, the trip is read again and says so. When it follows a join
  // of the same trip that was just refused, the person was already told why, so the second toast is left out.
  onRejected: (entry, error) => {
    const notJoined = error.reason === 'not_joined';
    const tripId = snapshots.get(entry.id)?.id ?? tripIdOf(entry);
    const quiet = notJoined && tripId !== null && refusedJoins.has(tripId);
    if (tripId !== null) refusedJoins.delete(tripId);
    refused(entry, error, notJoined, quiet);
  },
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

export interface MembershipRequest {
  /** The screen's query client. It is kept for the outbox handlers. */
  client: QueryClient;
  /** The trip the button was pressed on. */
  trip: Trip;
  /** True to join, false to leave. */
  joined: boolean;
  /** The signed-in person: they are added to (or taken off) the people preview at once. */
  person: Person | null;
}

/**
 * Joins or leaves a trip. The trip changes on screen before this returns; the write follows through the outbox. A join plays the
 * success haptic. Answers the outbox entry's id, or null when nothing could be saved (the trip is put back and a toast says so).
 * Never rejects.
 */
export async function requestMembership({ client, trip, joined, person }: MembershipRequest): Promise<string | null> {
  bindTripClient(client);
  // A new join starts afresh: a refusal of an earlier one no longer explains what comes next.
  if (joined) refusedJoins.delete(trip.id);
  const before = numbersOf(client, trip);
  applyMembership(client, trip.id, joined, person);
  if (joined) haptic('success');
  try {
    const entryId = await enqueue(joined ? joinEntry(trip.id) : leaveEntry(trip.id));
    snapshots.set(entryId, { id: trip.id, numbers: before });
    return entryId;
  } catch {
    restoreNumbers(client, trip.id, before);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** The manifest's `outbox` map for this part. Part 2 adds the kinds of its own writes. */
export const tripOutbox: Record<string, OutboxHandler> = {
  [JOIN_KIND]: joinHandler,
  [LEAVE_KIND]: leaveHandler,
};
