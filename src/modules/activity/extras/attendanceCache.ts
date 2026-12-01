/**
 * Changes to the cached attendance of an activity: the optimistic mark and removal that wait in the outbox, and putting things
 * back when the server refuses them.
 *
 * The cache holds the API envelope `{ data: Participant[], meta }` under `attendanceKey(id)`. Every function keeps that shape and
 * keeps the query's age, so a tap does not make the list look freshly fetched. A mark that has not reached the server has the
 * negative id of its employee (`-employee.id`, so one person is never two rows) and `pending: true`.
 *
 * Nothing here logs, and nothing keeps a name beyond the cache itself.
 */
import type { QueryClient } from '@tanstack/react-query';

import { nowMvt, toIso } from '@/features/datetime';

import { attendanceKey } from './keys';
import type { Attendee, Participant } from './types';

interface RowsData {
  data: Participant[];
  meta?: Record<string, unknown>;
}

function isRowsData(data: unknown): data is RowsData {
  return typeof data === 'object' && data !== null && Array.isArray((data as { data?: unknown }).data);
}

/** The newest mark first. A mark with no time goes last. */
function compareNewest(a: Participant, b: Participant): number {
  const left = a.joined_at ?? '';
  const right = b.joined_at ?? '';
  if (left === right) return 0;
  return left < right ? 1 : -1;
}

/** The marks, newest first. Marks made in the same second keep the order they came in (a waiting one is put in front of the list). */
export function newestFirst(rows: readonly Participant[]): Participant[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => compareNewest(a.row, b.row) || a.index - b.index)
    .map((item) => item.row);
}

/** The marks the cache holds for the activity, or undefined when none were read yet. */
export function readParticipants(client: QueryClient, activityId: number): Participant[] | undefined {
  const data = client.getQueryData(attendanceKey(activityId));
  return isRowsData(data) ? data.data : undefined;
}

/** Writes the marks over the cached ones (or makes the entry when none is cached), keeping the query's age. */
export function writeParticipants(client: QueryClient, activityId: number, rows: Participant[]): void {
  const key = attendanceKey(activityId);
  const cached = client.getQueryCache().find({ queryKey: [...key], exact: true });
  const data = cached?.state.data;
  if (cached && isRowsData(data)) {
    client.setQueryData(key, { ...data, data: rows }, { updatedAt: cached.state.dataUpdatedAt });
  } else {
    client.setQueryData(key, { data: rows, meta: {} });
  }
}

/** The mark of a person that is waiting in the outbox. */
export function pendingMark(attendee: Attendee, joinedAt: string = toIso(nowMvt())): Participant {
  return { id: -attendee.id, employee: attendee, joined_at: joinedAt, marked_by: null, pending: true };
}

/** What adding a person did: the row went in, or the person was on the list already. */
export type AddOutcome = 'added' | 'present';

/**
 * Shows a person as marked, at once, with a "Sending" mark. The same person twice is one row: when the list already holds them
 * (a real mark or one that is waiting) nothing changes and the answer is `present`.
 */
export function addPending(client: QueryClient, activityId: number, attendee: Attendee): AddOutcome {
  const rows = readParticipants(client, activityId) ?? [];
  if (rows.some((row) => row.employee.id === attendee.id)) return 'present';
  writeParticipants(client, activityId, newestFirst([pendingMark(attendee), ...rows]));
  return 'added';
}

/** Takes the waiting row of a person out (the server refused the mark, or the person took it back before it was sent). */
export function dropPending(client: QueryClient, activityId: number, employeeId: number): void {
  const rows = readParticipants(client, activityId);
  if (!rows || !rows.some((row) => row.employee.id === employeeId && isWaiting(row))) return;
  writeParticipants(client, activityId, rows.filter((row) => !(row.employee.id === employeeId && isWaiting(row))));
}

function isWaiting(row: Participant): boolean {
  return row.pending === true || row.id < 0;
}

/**
 * Writes the server's own mark over every row of that employee (the waiting one included), so one person is one row whatever
 * the order of the answers.
 */
export function settleMark(client: QueryClient, activityId: number, participant: Participant): void {
  const rows = readParticipants(client, activityId) ?? [];
  const others = rows.filter((row) => row.employee.id !== participant.employee.id);
  writeParticipants(client, activityId, newestFirst([participant, ...others]));
}

/** Takes a real mark out of the list, and gives it back (to put it where it was if the server refuses the removal). */
export function takeMark(client: QueryClient, activityId: number, participantId: number): Participant | undefined {
  const rows = readParticipants(client, activityId);
  const found = rows?.find((row) => row.id === participantId);
  if (!rows || !found) return undefined;
  writeParticipants(client, activityId, rows.filter((row) => row.id !== participantId));
  return found;
}

/** Puts a mark back (a refused removal). A person already on the list is not added twice. */
export function putBack(client: QueryClient, activityId: number, participant: Participant): void {
  const rows = readParticipants(client, activityId) ?? [];
  if (rows.some((row) => row.employee.id === participant.employee.id)) return;
  writeParticipants(client, activityId, newestFirst([participant, ...rows]));
}

/** What the outbox still holds for an activity: the employees to be marked and the marks to be taken away. */
export interface PendingWrites {
  adds: ReadonlySet<number>;
  removes: ReadonlySet<number>;
}

/**
 * What the screen shows after a read: the server's marks, less the ones whose removal is still waiting in the outbox, plus the
 * waiting marks the cache already showed (a read that lands while the queue is still sending must not make them vanish for a
 * moment). A waiting mark the outbox no longer holds is dropped: it was sent, or refused.
 */
export function mergePending(server: readonly Participant[], previous: readonly Participant[] | undefined, pending: PendingWrites): Participant[] {
  const kept = server.filter((row) => !pending.removes.has(row.id));
  // Only the marks that stay count as the person being on the list: a mark whose removal waits is going, so a new waiting mark
  // of the same person (taken away, then marked again) must stay in view.
  const known = new Set(kept.map((row) => row.employee.id));
  const carried = (previous ?? []).filter((row) => isWaiting(row) && pending.adds.has(row.employee.id) && !known.has(row.employee.id));
  return newestFirst([...carried, ...kept]);
}
