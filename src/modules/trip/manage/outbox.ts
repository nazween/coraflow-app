/**
 * The writes of part 2 (create, update, delete, participant_add, participant_remove, third_party_add, roll_call, departed,
 * returned): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The write is saved in the outbox. The outbox sends it with its own id as the Idempotency-Key, so a lost answer never
 *      adds a person twice or sends a second announcement; a write made without a connection waits on the phone.
 *   2. Edits, deletes, people and the departed and returned marks change the cached trips at once (in every list and in the
 *      detail). The cache as it was is kept by entry id. When the server refuses the write for good (a 409 `full`, a 403, a 404,
 *      a 422) the cache is put back, the lists are asked again and a toast says the server's sentence ("This trip is full.").
 *   3. A new trip changes nothing before the server answers: the form waits for the answer while the phone is online (it has to
 *      show "That trip already exists" and the people file's summary, and to put a 422 under its field), and lets the entry go on
 *      by itself when the phone is offline or the answer is slow.
 *   4. A roll call is one entry per Save. A Save that replaces an unsent earlier one for the same trip and direction takes that
 *      one out of the queue first (while it has never been tried), so the gate's phone never sends two versions of one list.
 *   5. Whatever the answer, the module's queries are marked stale so every screen ends up with what the server holds.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindManageClient`). After a restart that has not mounted a trip screen yet, a refusal changes nothing on screen and the next
 * read of a list corrects it.
 *
 * Nothing here keeps or logs a name: only ids, counts and the server's own sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';
import { discardPicked, type PickedFile } from '@/lib/files';
import { getOutbox, type EnqueueInput, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { haptic, toast } from '@/ui';

import { bindTripClient } from '../outbox';
import { afterWriteKeys } from '../keys';
import { putTrip } from '../cache';
import { parseTrip, parseTripDetail } from '../schemas';
import type { Trip } from '../types';
import {
  CREATE_KIND,
  DELETE_KIND,
  DEPARTED_KIND,
  PARTICIPANT_ADD_KIND,
  PARTICIPANT_REMOVE_KIND,
  RETURNED_KIND,
  ROLL_CALL_KIND,
  THIRD_PARTY_ADD_KIND,
  UPDATE_KIND,
  createEntry,
  deleteEntry,
  departedEntry,
  guestAddEntry,
  guestRemoveEntry,
  participantAddEntry,
  returnedEntry,
  rollCallEntry,
  rollCallPath,
  staffRemoveEntry,
  tripIdOfPath,
  updateEntry,
} from './api';
import {
  addGuest,
  addStaff,
  capture,
  hasStaff,
  markFlag,
  patchTrip,
  putDetail,
  removeGuest,
  removeStaff,
  removeTrip,
  restore,
  type Snapshot,
  type TripPatch,
} from './cache';
import {
  CREATED_SENTENCE,
  EXISTED_SENTENCE,
  NOT_SAVED_MESSAGE,
  manageSentence,
  summaryLine,
} from './format';
import { rollCallKey } from './keys';
import { dropSent, fillMarks } from './rollCallStore';
import { buildRollCallBody, marksOfBody, parseCreateResult, parseRollCall, rejectionOf, type MarkMap } from './schemas';
import type { CreateBody, Rejection, RollCall, RollMode, UpdateBody } from './types';

export { NOT_SAVED_MESSAGE };

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindManageClient`). */
export function bindManageClient(client: QueryClient): void {
  boundClient = client;
  // Part 1's handlers (join, leave) use the same client.
  bindTripClient(client);
}

/** Binds the client of the app to part 2 (and part 1) for as long as the screen is mounted. Answers the client. */
export function useBindManageClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindManageClient(client);
  }, [client]);
  return client;
}

/** What each pending write changed, by entry id: where a refusal puts it back. */
const snapshots = new Map<string, Snapshot>();

/** What the server said to an entry a screen is waiting for. */
export type EntryOutcome = { kind: 'done'; data: unknown } | { kind: 'refused'; rejection: Rejection };
const watchers = new Map<string, (outcome: EntryOutcome) => void>();

/**
 * Asks to be told what the server says to an entry, instead of the toast the handler shows when nobody is waiting. Answers the
 * function that stops waiting.
 */
export function watchEntry(entryId: string, listener: (outcome: EntryOutcome) => void): () => void {
  watchers.set(entryId, listener);
  return () => {
    if (watchers.get(entryId) === listener) watchers.delete(entryId);
  };
}

/** How long a form waits for the server's answer before it lets the write go on by itself. */
export const ANSWER_WAIT_MS = 20_000;

/** Waits for the answer to an entry: its outcome, or `'queued'` when it takes longer than `ms`. */
export function waitForEntry(entryId: string, ms: number = ANSWER_WAIT_MS): Promise<EntryOutcome | 'queued'> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = watchEntry(entryId, (outcome) => {
      if (timer) clearTimeout(timer);
      resolve(outcome);
    });
    timer = setTimeout(() => {
      stop();
      resolve('queued');
    }, ms);
  });
}

/** Forgets everything the handlers hold. For the tests. */
export function resetManageOutboxState(): void {
  snapshots.clear();
  watchers.clear();
  boundClient = null;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('trip.manage.outbox', () => {
  snapshots.clear();
  watchers.clear();
});

function refresh(client: QueryClient, id: number | null): void {
  void invalidateForNotice(client, afterWriteKeys(id ?? undefined));
}

/** A dead entry is not kept: the person was told, and nothing is left to retry. */
function forget(entry: OutboxEntry): void {
  void getOutbox()
    ?.dismiss(entry.id)
    .catch(() => undefined);
}

function putBack(entry: OutboxEntry): void {
  const snapshot = snapshots.get(entry.id);
  snapshots.delete(entry.id);
  const client = boundClient;
  if (!client) return;
  if (snapshot) restore(client, snapshot);
  refresh(client, snapshot?.id ?? tripIdOfPath(entry.path));
}

/** Hands the outcome to the screen that waits for it. Answers false when nobody does (the handler then speaks itself). */
function settle(entry: OutboxEntry, outcome: EntryOutcome): boolean {
  const watcher = watchers.get(entry.id);
  if (!watcher) return false;
  watchers.delete(entry.id);
  watcher(outcome);
  return true;
}

function say(rejection: Rejection): void {
  toast({ message: manageSentence(rejection), tone: 'danger' });
}

/** The picked people file belongs to this entry only; the copy in the cache folder goes once the entry is finished. */
function dropFiles(entry: OutboxEntry): void {
  for (const file of entry.files) {
    try {
      discardPicked(file.uri);
    } catch {
      // Already gone.
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

export const createHandler: OutboxHandler = {
  onDone(entry, data) {
    dropFiles(entry);
    const result = parseCreateResult(data);
    const client = boundClient;
    if (client) {
      if (result.trip) putDetail(client, result.trip);
      refresh(client, null);
    }
    if (settle(entry, { kind: 'done', data })) return;
    // Nobody waited (the phone was offline when the trip was made): say what happened.
    if (result.existed) toast({ message: EXISTED_SENTENCE, tone: 'info' });
    else toast({ message: result.import ? `${CREATED_SENTENCE} ${summaryLine(result.import)}` : CREATED_SENTENCE });
  },
  onRejected(entry, error) {
    const rejection = rejectionOf(error);
    forget(entry);
    // A form that waits keeps the picked file on screen so the person can fix a field and send it again: the copy must still be
    // there then. It goes when nobody waits (the sign-out wipe removes a copy a form never sent again).
    if (settle(entry, { kind: 'refused', rejection })) return;
    dropFiles(entry);
    say(rejection);
  },
};

export const updateHandler: OutboxHandler = {
  onDone(entry, data) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (client) {
      const detail = parseTripDetail(data);
      if (detail) putDetail(client, detail);
      refresh(client, tripIdOfPath(entry.path));
    }
    settle(entry, { kind: 'done', data });
  },
  onRejected(entry, error) {
    putBack(entry);
    const rejection = rejectionOf(error);
    forget(entry);
    if (!settle(entry, { kind: 'refused', rejection })) say(rejection);
  },
};

export const deleteHandler: OutboxHandler = {
  onDone(entry) {
    snapshots.delete(entry.id);
    const client = boundClient;
    const id = tripIdOfPath(entry.path);
    if (client) {
      if (id !== null) removeTrip(client, id);
      refresh(client, null);
    }
  },
  onRejected(entry, error) {
    // "Not found" means the trip is gone already, which is what the person wanted: nothing is put back.
    if (error.status === 404) {
      snapshots.delete(entry.id);
      if (boundClient) refresh(boundClient, null);
      forget(entry);
      return;
    }
    putBack(entry);
    forget(entry);
    say(rejectionOf(error));
  },
};

/** The answer of a people write is the trip with its people: it replaces what the phone showed. */
function peopleDone(entry: OutboxEntry, data: unknown): void {
  snapshots.delete(entry.id);
  const client = boundClient;
  if (!client) return;
  const detail = parseTripDetail(data);
  if (detail) putDetail(client, detail);
  refresh(client, tripIdOfPath(entry.path));
}

function peopleRejected(entry: OutboxEntry, error: OutboxError): void {
  putBack(entry);
  forget(entry);
  say(rejectionOf(error));
}

export const participantAddHandler: OutboxHandler = { onDone: peopleDone, onRejected: peopleRejected };

export const participantRemoveHandler: OutboxHandler = {
  onDone: peopleDone,
  onRejected(entry, error) {
    // "Not on this trip" means somebody took them off already: the screen is right, the trip is only read again.
    if (error.status === 404) {
      snapshots.delete(entry.id);
      if (boundClient) refresh(boundClient, tripIdOfPath(entry.path));
      forget(entry);
      return;
    }
    peopleRejected(entry, error);
  },
};

export const thirdPartyAddHandler: OutboxHandler = { onDone: peopleDone, onRejected: peopleRejected };

export const rollCallHandler: OutboxHandler = {
  onDone(entry, data) {
    const client = boundClient;
    const id = tripIdOfPath(entry.path);
    if (id === null) return;
    // The ticks stay on the screen until the server has them (so nothing flickers while the entry waits in the outbox); now the
    // ones it took are no longer a difference.
    const sent = marksOfBody(entry.body);
    if (sent) dropSent(id, sent.mode, sent.marks);
    if (!client) return;
    // The answer is the roll call as it is now: the screen shows it as "Saved on the server". Only a roll call a screen has read
    // is written: a query made here would lack the screen's `persist: false` and could reach the disk of a personal phone.
    const key = rollCallKey(id);
    if (client.getQueryCache().find({ queryKey: key, exact: true })) {
      client.setQueryData(key, { data: parseRollCall(data), meta: {} });
    }
    refresh(client, id);
  },
  onRejected(entry, error) {
    // A refusal for good (a 403, a 422) gives the marks back, so the person can look and save again instead of ticking everybody
    // once more. (They are on the screen still, unless the app was restarted since the Save; what was ticked since wins.)
    const id = tripIdOfPath(entry.path);
    const sent = marksOfBody(entry.body);
    if (id !== null && sent) fillMarks(id, sent.mode, sent.marks);
    forget(entry);
    say(rejectionOf(error));
  },
};

function flagHandler(flag: 'departed' | 'returned'): OutboxHandler {
  return {
    onDone(entry, data) {
      snapshots.delete(entry.id);
      const client = boundClient;
      if (!client) return;
      const trip = parseTrip(data);
      if (trip) putTrip(client, trip);
      else {
        const id = tripIdOfPath(entry.path);
        if (id !== null) markFlag(client, id, flag);
      }
      refresh(client, tripIdOfPath(entry.path));
    },
    onRejected(entry, error) {
      putBack(entry);
      forget(entry);
      say(rejectionOf(error));
    },
  };
}

export const departedHandler = flagHandler('departed');
export const returnedHandler = flagHandler('returned');

/** The manifest's `outbox` map for this part. */
export const manageOutbox: Record<string, OutboxHandler> = {
  [CREATE_KIND]: createHandler,
  [UPDATE_KIND]: updateHandler,
  [DELETE_KIND]: deleteHandler,
  [PARTICIPANT_ADD_KIND]: participantAddHandler,
  [PARTICIPANT_REMOVE_KIND]: participantRemoveHandler,
  [THIRD_PARTY_ADD_KIND]: thirdPartyAddHandler,
  [ROLL_CALL_KIND]: rollCallHandler,
  [DEPARTED_KIND]: departedHandler,
  [RETURNED_KIND]: returnedHandler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** Saves an entry. Answers its id, or null when the phone could not save it (a toast says so). Never rejects. */
async function enqueueOrToast(input: EnqueueInput): Promise<string | null> {
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  try {
    return await outbox.enqueue(input);
  } catch {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** Saves a new trip for sending. Nothing changes on screen before the server answers. Answers the entry id, or null. */
export async function sendCreate(client: QueryClient, body: CreateBody, file?: PickedFile | null): Promise<string | null> {
  bindManageClient(client);
  return enqueueOrToast(createEntry(body, file));
}

/** The fields of a trip an edit changes, as the lists show them. */
function patchOf(body: UpdateBody): TripPatch {
  const patch: TripPatch = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.departure_at !== undefined) patch.departure_at = body.departure_at;
  if (body.return_at !== undefined) patch.return_at = body.return_at;
  if (body.location !== undefined) patch.location = body.location;
  if (body.max_participants !== undefined) patch.max_participants = body.max_participants;
  if (body.visibility !== undefined) patch.visibility = body.visibility;
  if (body.status !== undefined) patch.status = body.status.toLowerCase() as Trip['status'];
  return patch;
}

/** The edit shows at once and goes to the outbox. Answers the entry id, or null (the cache is then as it was). */
export async function sendUpdate(client: QueryClient, trip: Trip, body: UpdateBody): Promise<string | null> {
  bindManageClient(client);
  const snapshot = capture(client, trip.id);
  patchTrip(client, trip.id, patchOf(body));
  const id = await enqueueOrToast(updateEntry(trip.id, body));
  if (id === null) {
    restore(client, snapshot);
    return null;
  }
  snapshots.set(id, snapshot);
  return id;
}

/** The trip leaves the lists at once and the DELETE goes to the outbox. */
export async function sendDelete(client: QueryClient, trip: Trip): Promise<string | null> {
  bindManageClient(client);
  const snapshot = capture(client, trip.id);
  removeTrip(client, trip.id);
  const id = await enqueueOrToast(deleteEntry(trip.id));
  if (id === null) {
    restore(client, snapshot);
    return null;
  }
  snapshots.set(id, snapshot);
  return id;
}

/** Adds a person to the trip on screen and queues the write. */
export async function sendAddStaff(client: QueryClient, trip: Trip, person: Person): Promise<string | null> {
  bindManageClient(client);
  // On the trip already (a second tap on the same row before the list caught up): nothing to write.
  if (hasStaff(client, trip.id, person.staff_id)) return null;
  const snapshot = capture(client, trip.id);
  addStaff(client, trip.id, person);
  const id = await enqueueOrToast(participantAddEntry(trip.id, person.staff_id));
  if (id === null) {
    restore(client, snapshot);
    return null;
  }
  snapshots.set(id, snapshot);
  return id;
}

/** Takes a person off the trip on screen and queues the write. */
export async function sendRemoveStaff(client: QueryClient, trip: Trip, staffId: string): Promise<string | null> {
  bindManageClient(client);
  const snapshot = capture(client, trip.id);
  removeStaff(client, trip.id, staffId);
  const id = await enqueueOrToast(staffRemoveEntry(trip.id, staffId));
  if (id === null) {
    restore(client, snapshot);
    return null;
  }
  snapshots.set(id, snapshot);
  return id;
}

/** The id a guest has on screen until the server has given it a real one (always negative, so it is never sent). */
let nextTemporaryId = -1;

/** Adds a guest to the trip on screen (with a temporary id) and queues the write. */
export async function sendAddGuest(client: QueryClient, trip: Trip, guest: { name: string; organization: string }): Promise<string | null> {
  bindManageClient(client);
  const snapshot = capture(client, trip.id);
  const organization = guest.organization.trim();
  addGuest(client, trip.id, { id: nextTemporaryId--, name: guest.name.trim(), organization: organization === '' ? null : organization });
  const id = await enqueueOrToast(guestAddEntry(trip.id, guest));
  if (id === null) {
    restore(client, snapshot);
    return null;
  }
  snapshots.set(id, snapshot);
  return id;
}

/** Takes a guest off the trip on screen and queues the write. A guest the server has not numbered yet cannot be removed. */
export async function sendRemoveGuest(client: QueryClient, trip: Trip, guestId: number): Promise<string | null> {
  if (guestId <= 0) return null;
  bindManageClient(client);
  const snapshot = capture(client, trip.id);
  removeGuest(client, trip.id, guestId);
  const id = await enqueueOrToast(guestRemoveEntry(trip.id, guestId));
  if (id === null) {
    restore(client, snapshot);
    return null;
  }
  snapshots.set(id, snapshot);
  return id;
}

/** The roll call entries of this trip and direction that were never tried: the ones a new Save replaces. */
async function unsentRollCalls(tripId: number, mode: RollMode): Promise<OutboxEntry[]> {
  const outbox = getOutbox();
  if (!outbox) return [];
  try {
    const entries = await outbox.list({ module: 'trip', kind: ROLL_CALL_KIND, states: ['pending'] });
    return entries.filter((entry) => entry.path === rollCallPath(tripId) && entry.attempts === 0 && marksOfBody(entry.body)?.mode === mode);
  } catch {
    return [];
  }
}

/**
 * Saves the marks of one direction as ONE write. An earlier roll call of the same trip and direction that has not been tried yet
 * (the phone had no connection, or the person saved twice) is taken out of the queue first, so the latest replaces it. One that
 * is already on its way stays: the outbox sends in order, so the later one lands after it and wins. Answers the entry id, or null
 * (a toast says why; the marks stay where they were).
 */
export async function sendRollCall(tripId: number, roll: RollCall, mode: RollMode, marks: MarkMap): Promise<string | null> {
  const outbox = getOutbox();
  const body = buildRollCallBody(roll, mode, marks);
  for (const entry of await unsentRollCalls(tripId, mode)) {
    try {
      await outbox?.cancel(entry.id);
    } catch {
      // It stays in the queue and is sent first; the new one then replaces it on the server.
    }
  }
  return enqueueOrToast(rollCallEntry(tripId, body));
}

/** Marks the trip as left or back: the flag shows at once and the write goes to the outbox after any roll call before it. */
export async function sendMark(client: QueryClient, trip: Trip, mark: 'departed' | 'returned'): Promise<string | null> {
  bindManageClient(client);
  const snapshot = capture(client, trip.id);
  markFlag(client, trip.id, mark);
  haptic('success');
  const id = await enqueueOrToast(mark === 'departed' ? departedEntry(trip.id) : returnedEntry(trip.id));
  if (id === null) {
    restore(client, snapshot);
    return null;
  }
  snapshots.set(id, snapshot);
  return id;
}
