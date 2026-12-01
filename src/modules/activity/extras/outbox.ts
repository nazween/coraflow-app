/**
 * Marking someone present and taking a mark away (ACT-10 to ACT-12): the optimistic change, the outbox entry and its answers.
 *
 *   1. The person shows in the list at once, with a "Sending" mark and the negative id of their employee row. The same person
 *      twice is one row: a second tap finds the first and does nothing, so one tap makes one entry.
 *   2. The write is saved in the outbox (`attendance_add`: POST /activities/{id}/participants {employee_id},
 *      `attendance_remove`: DELETE /activities/{id}/participants/{pid}). The outbox sends it with its own id as the
 *      Idempotency-Key, so a lost answer never marks twice; a mark made with no signal waits on the phone, and the queue sends
 *      them one at a time, in the order they were made.
 *   3. When the server accepted it, its own row replaces the waiting one. When it refused for good the cache goes back to what
 *      it was and a toast says why, in the server's own sentence, except for the two refusals the app has words for:
 *      409 `not_started` ("You can mark people once the activity has started.") and 409 `attendance_off` ("Attendance is not
 *      tracked for this activity.", which also closes the attendance screen).
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last attendance screen
 * (`bindAttendanceClient`), and the screen hears of `attendance_off` through `onAttendanceOff`. After a restart that has not
 * mounted the screen yet, a refusal changes nothing on screen and the next read of the list corrects it: a read keeps a waiting
 * mark only while the outbox still holds its entry (`mergePending`).
 *
 * Nothing here keeps or logs a name: only ids, counts and the server's own sentences.
 */
import type { QueryClient } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { ACTIVITY_MODULE, enqueue } from '../api';
import { activityDetailKey } from '../keys';
import { NOT_SAVED_MESSAGE, sentenceOf } from '../outbox';

import { ATTENDANCE_ADD_KIND, ATTENDANCE_REMOVE_KIND, addEntry, removeEntry } from './api';
import { addPending, dropPending, putBack, settleMark, takeMark, type PendingWrites } from './attendanceCache';
import { attendanceKey } from './keys';
import { parseParticipant } from './schemas';
import type { Attendee, Participant } from './types';

export const NOT_STARTED_MESSAGE = 'You can mark people once the activity has started.';
export const ATTENDANCE_OFF_MESSAGE = 'Attendance is not tracked for this activity.';
export const STILL_SENDING_MESSAGE = 'That mark is being sent. You can remove it once it shows as present.';

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. The attendance screen calls it as it mounts. */
export function bindAttendanceClient(client: QueryClient): void {
  boundClient = client;
}

/** The mark a removal took out of the list, by entry id: where a refusal puts it back. */
const taken = new Map<string, { activityId: number; participant: Participant }>();

const offListeners = new Set<(activityId: number) => void>();

/** Hears of a 409 `attendance_off` on a write of an activity. The attendance screen closes when it is its own. Returns the stop. */
export function onAttendanceOff(listener: (activityId: number) => void): () => void {
  offListeners.add(listener);
  return () => {
    offListeners.delete(listener);
  };
}

function emitAttendanceOff(activityId: number): void {
  for (const listener of [...offListeners]) listener(activityId);
}

/** Forgets everything the handlers hold. For the tests. */
export function resetAttendanceState(): void {
  taken.clear();
  offListeners.clear();
  boundClient = null;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('activity.attendance', () => {
  taken.clear();
});

interface EntryTarget {
  activityId: number;
  /** The mark a DELETE is about, or null for the POST. */
  participantId: number | null;
}

const ENTRY_PATH = /^\/activities\/(\d+)\/participants(?:\/(\d+))?$/;

/** The activity (and mark) an entry is about, from its path, or null when the entry is not one of this part's. */
export function targetOf(entry: Pick<OutboxEntry, 'path'>): EntryTarget | null {
  const match = ENTRY_PATH.exec(entry.path);
  if (!match) return null;
  return { activityId: Number(match[1]), participantId: match[2] === undefined ? null : Number(match[2]) };
}

/** The employee a POST marks, from its body, or null. */
function employeeOf(entry: Pick<OutboxEntry, 'body'>): number | null {
  const body = entry.body as { employee_id?: unknown } | null;
  return body && typeof body.employee_id === 'number' && Number.isInteger(body.employee_id) ? body.employee_id : null;
}

const ATTENDANCE_KINDS: readonly string[] = [ATTENDANCE_ADD_KIND, ATTENDANCE_REMOVE_KIND];

async function waitingEntries(activityId: number): Promise<OutboxEntry[]> {
  const outbox = getOutbox();
  if (!outbox) return [];
  try {
    const entries = await outbox.list({ module: ACTIVITY_MODULE, states: ['pending', 'sending'] });
    return entries.filter((entry) => ATTENDANCE_KINDS.includes(entry.kind) && targetOf(entry)?.activityId === activityId);
  } catch {
    return [];
  }
}

/** The marks and removals of an activity that are still waiting in the outbox (waiting, retrying or in flight). */
export async function readPendingWrites(activityId: number): Promise<PendingWrites> {
  const adds = new Set<number>();
  const removes = new Set<number>();
  for (const entry of await waitingEntries(activityId)) {
    const target = targetOf(entry);
    if (entry.kind === ATTENDANCE_ADD_KIND) {
      const employee = employeeOf(entry);
      if (employee !== null) adds.add(employee);
    } else if (target?.participantId != null) {
      removes.add(target.participantId);
    }
  }
  return { adds, removes };
}

function refresh(client: QueryClient, activityId: number): void {
  // The detail key holds the attendance key by prefix: the count on the detail and the list both read again.
  void invalidateForNotice(client, [[...activityDetailKey(activityId)], [...attendanceKey(activityId)]]);
}

/** After an accepted write the list is read again, but only once the queue has nothing more for this activity: each answer is already in the cache. */
async function refreshWhenIdle(client: QueryClient, entry: OutboxEntry, activityId: number): Promise<void> {
  const others = (await waitingEntries(activityId)).filter((other) => other.id !== entry.id);
  if (others.length === 0) refresh(client, activityId);
}

/** A dead entry is not kept: the toast told the person, and nothing is left to retry. */
function forget(entry: OutboxEntry): void {
  void getOutbox()
    ?.dismiss(entry.id)
    .catch(() => undefined);
}

/** The sentence for a refusal: the two the app has words for, else the server's own. */
export function refusalMessage(error: Pick<OutboxError, 'message' | 'fields' | 'reason'>): string {
  if (error.reason === 'not_started') return NOT_STARTED_MESSAGE;
  if (error.reason === 'attendance_off') return ATTENDANCE_OFF_MESSAGE;
  return sentenceOf(error);
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

async function addAccepted(entry: OutboxEntry, data: unknown): Promise<void> {
  const target = targetOf(entry);
  const client = boundClient;
  if (!client || !target) return;
  const participant = parseParticipant(data);
  if (participant) {
    settleMark(client, target.activityId, participant);
  } else {
    // An answer the app cannot read: the waiting row goes, and the read that follows shows the real mark.
    const employee = employeeOf(entry);
    if (employee !== null) dropPending(client, target.activityId, employee);
    refresh(client, target.activityId);
    return;
  }
  await refreshWhenIdle(client, entry, target.activityId);
}

function addRefused(entry: OutboxEntry, error: OutboxError): void {
  const target = targetOf(entry);
  const client = boundClient;
  if (client && target) {
    const employee = employeeOf(entry);
    if (employee !== null) dropPending(client, target.activityId, employee);
    refresh(client, target.activityId);
  }
  toast({ message: refusalMessage(error), tone: 'danger' });
  if (target && error.reason === 'attendance_off') emitAttendanceOff(target.activityId);
  forget(entry);
}

async function removeAccepted(entry: OutboxEntry): Promise<void> {
  taken.delete(entry.id);
  const target = targetOf(entry);
  const client = boundClient;
  if (!client || !target) return;
  await refreshWhenIdle(client, entry, target.activityId);
}

function removeRefused(entry: OutboxEntry, error: OutboxError): void {
  const note = taken.get(entry.id);
  taken.delete(entry.id);
  const target = targetOf(entry);
  const client = boundClient;
  // A mark the server cannot find is gone, which is what the person wanted: it stays off the list, and nothing is said.
  const gone = error.status === 404;
  if (client && target) {
    if (note && !gone) putBack(client, note.activityId, note.participant);
    refresh(client, target.activityId);
  }
  if (!gone) {
    toast({ message: refusalMessage(error), tone: 'danger' });
    if (target && error.reason === 'attendance_off') emitAttendanceOff(target.activityId);
  }
  forget(entry);
}

/** The manifest's `outbox` entries for this part. */
export const attendanceOutbox: Record<string, OutboxHandler> = {
  [ATTENDANCE_ADD_KIND]: { onDone: addAccepted, onRejected: addRefused },
  [ATTENDANCE_REMOVE_KIND]: { onDone: removeAccepted, onRejected: removeRefused },
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** `queued`: shown at once and saved for sending. `present`: the person was on the list already, nothing was done. `failed`: the phone could not save it. */
export type MarkResult = 'queued' | 'present' | 'failed';

export interface MarkRequest {
  /** The screen's query client. It is kept for the outbox handlers. */
  client: QueryClient;
  activityId: number;
  attendee: Attendee;
}

/**
 * Marks a person present. They show in the list before this returns; the write follows through the outbox. Never rejects.
 * A second call for the same person finds the first one's row and does nothing.
 */
export async function requestMark({ client, activityId, attendee }: MarkRequest): Promise<MarkResult> {
  bindAttendanceClient(client);
  if (addPending(client, activityId, attendee) === 'present') return 'present';
  try {
    await enqueue(addEntry(activityId, attendee.id));
    return 'queued';
  } catch {
    dropPending(client, activityId, attendee.id);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return 'failed';
  }
}

/**
 * `queued`: the mark left the list and its removal is saved for sending. `taken_back`: the mark had not been sent, so it is
 * simply gone. `sending`: the mark is being sent just now and cannot be taken back yet. `failed`: the phone could not save it.
 */
export type RemoveResult = 'queued' | 'taken_back' | 'sending' | 'failed';

export interface RemoveRequest {
  client: QueryClient;
  activityId: number;
  participant: Participant;
}

/** Takes a mark away. It leaves the list at once; a refusal brings it back. Never rejects. */
export async function requestRemove({ client, activityId, participant }: RemoveRequest): Promise<RemoveResult> {
  bindAttendanceClient(client);

  if (participant.pending === true || participant.id < 0) {
    // The mark is still in the outbox: cancel it there, so the server never hears of it. Once it is on its way it cannot be
    // cancelled, and the person is asked to wait for it to show as present.
    const outbox = getOutbox();
    const waiting = (await waitingEntries(activityId)).find(
      (entry) => entry.kind === ATTENDANCE_ADD_KIND && employeeOf(entry) === participant.employee.id,
    );
    if (waiting && outbox && !(await outbox.cancel(waiting.id).catch(() => false))) {
      toast({ message: STILL_SENDING_MESSAGE, tone: 'info' });
      return 'sending';
    }
    dropPending(client, activityId, participant.employee.id);
    // No waiting entry: the mark may already have reached the server (accepted after a restart, before this screen was open).
    // Reading the list again brings the real mark back, with a Remove that works, instead of losing the removal quietly.
    if (!waiting) refresh(client, activityId);
    return 'taken_back';
  }

  const before = takeMark(client, activityId, participant.id) ?? participant;
  try {
    const entryId = await enqueue(removeEntry(activityId, participant.id));
    taken.set(entryId, { activityId, participant: before });
    return 'queued';
  } catch {
    putBack(client, activityId, before);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return 'failed';
  }
}
