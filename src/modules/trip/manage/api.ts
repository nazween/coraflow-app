/**
 * The calls of part 2 of the trip module (wave B plan 3.3). Reads are plain calls; every write is an outbox entry (so it carries
 * its entry id as the Idempotency-Key and waits on the phone while there is no connection), except the people file of "Import
 * from a file", which shows its summary at once and so needs a connection.
 *
 *   GET    /trips?scope=manage|history|security&cursor=      Trip[]                (part 1's `fetchTrips`)
 *   GET    /trips/{id}/candidates?q=                         Person[]              staff who are not on the trip
 *   GET    /trips/{id}/roll-call                             {staff, third_party}  Security, Admin
 *   GET    /hr/departments                                   [{name}]              only for `department.manage`
 *
 *   POST   /trips                          create       JSON, or multipart when a people file is attached   -> {trip, import, existed}
 *   PATCH  /trips/{id}                     update       the changed fields                                  -> TripDetail
 *   DELETE /trips/{id}                     delete                                                           -> 204
 *   POST   /trips/{id}/participants        participant_add     {staff_id}                                   -> TripDetail (409 full)
 *   DELETE /trips/{id}/participants/staff/{staffId}       participant_remove                                -> TripDetail
 *   DELETE /trips/{id}/participants/third-party/{tpId}    participant_remove                                -> TripDetail
 *   POST   /trips/{id}/participants/third-party   third_party_add   {name, organization?}                   -> TripDetail
 *   POST   /trips/{id}/roll-call           roll_call    {mode, staff, third_party}                          -> RollCall
 *   POST   /trips/{id}/departed            departed                                                         -> Trip
 *   POST   /trips/{id}/returned            returned                                                         -> Trip
 *   POST   /trips/{id}/participants/import (multipart `file`, direct upload)                                -> ImportSummary
 */
import { api, newIdempotencyKey } from '@/lib/api';
import { appendFile, toFormFile, type PickedFile } from '@/lib/files';
import type { EnqueueInput, OutboxFile } from '@/lib/outbox';
import type { Person } from '@/features/workflow';

import { isTripId } from '../api';
import { parseCandidates, parseDepartmentNames, parseImportSummary, parseRollCall } from './schemas';
import type { CreateBody, ImportSummary, RollCall, RollCallBody, UpdateBody } from './types';

export const CREATE_KIND = 'create';
export const UPDATE_KIND = 'update';
export const DELETE_KIND = 'delete';
export const PARTICIPANT_ADD_KIND = 'participant_add';
export const PARTICIPANT_REMOVE_KIND = 'participant_remove';
export const THIRD_PARTY_ADD_KIND = 'third_party_add';
export const ROLL_CALL_KIND = 'roll_call';
export const DEPARTED_KIND = 'departed';
export const RETURNED_KIND = 'returned';

/** The name of the people file's multipart field on create. */
export const CSV_FIELD = 'participants_csv';
/** The name of the people file's multipart field on import. */
export const IMPORT_FIELD = 'file';

function checkedId(id: number | string): string {
  if (!isTripId(id)) throw new Error('That is not a trip.');
  return String(id);
}

export const tripPath = (id: number | string): string => `/trips/${checkedId(id)}`;
export const participantsPath = (id: number | string): string => `${tripPath(id)}/participants`;
export const guestsPath = (id: number | string): string => `${participantsPath(id)}/third-party`;
export const rollCallPath = (id: number | string): string => `${tripPath(id)}/roll-call`;

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

/** Staff who are not on the trip and match what was typed (part of a name or of a staff ID; empty lists everybody). */
export async function fetchCandidates(id: number | string, query: string, signal?: AbortSignal): Promise<Person[]> {
  const result = await api.get<unknown>(`${tripPath(id)}/candidates`, { query: { q: query === '' ? undefined : query }, signal });
  return parseCandidates(result.data);
}

/** Who was ticked at the gate. */
export async function fetchRollCall(id: number | string, signal?: AbortSignal): Promise<{ data: RollCall; meta: Record<string, unknown> }> {
  const result = await api.get<unknown>(rollCallPath(id), { signal });
  return { data: parseRollCall(result.data), meta: (result.meta ?? {}) as Record<string, unknown> };
}

/** The department names the person may pick from (needs `department.manage`). */
export async function fetchDepartmentNames(signal?: AbortSignal): Promise<{ data: string[]; meta: Record<string, unknown> }> {
  const result = await api.get<unknown>('/hr/departments', { signal });
  return { data: parseDepartmentNames(result.data), meta: (result.meta ?? {}) as Record<string, unknown> };
}

/**
 * Sends a people file to a trip and answers its summary. A direct upload: the person is looking at the screen waiting for the
 * summary, so it is not queued. The Idempotency-Key is new for each call. Throws an `ApiError` (a 422 says what is wrong with
 * the file, a 403 or 404 says the trip is not theirs or is gone).
 */
export async function uploadParticipants(id: number | string, file: PickedFile): Promise<ImportSummary> {
  const form = new FormData();
  appendFile(form, IMPORT_FIELD, file);
  const result = await api.upload<unknown>(`${participantsPath(id)}/import`, form, { idempotencyKey: newIdempotencyKey() });
  return (
    parseImportSummary(result.data) ?? { total_rows: 0, added: 0, unmatched: 0, duplicates: 0, skipped_full: 0, unmatched_list: [] }
  );
}

// ---------------------------------------------------------------------------------------------------------
// The outbox entries of the writes
// ---------------------------------------------------------------------------------------------------------

function outboxFile(file: PickedFile): OutboxFile {
  const form = toFormFile(file);
  return { field: CSV_FIELD, uri: form.uri, name: form.name, type: form.type };
}

/** A new trip; with a people file it goes as multipart (the shell's sender turns `files` and `body` into the form). */
export function createEntry(body: CreateBody, file?: PickedFile | null): EnqueueInput {
  return { module: 'trip', kind: CREATE_KIND, method: 'POST', path: '/trips', body, ...(file ? { files: [outboxFile(file)] } : {}) };
}

/** The changed fields of a trip. */
export function updateEntry(id: number | string, body: UpdateBody): EnqueueInput {
  return { module: 'trip', kind: UPDATE_KIND, method: 'PATCH', path: tripPath(id), body };
}

export function deleteEntry(id: number | string): EnqueueInput {
  return { module: 'trip', kind: DELETE_KIND, method: 'DELETE', path: tripPath(id) };
}

export function participantAddEntry(id: number | string, staffId: string): EnqueueInput {
  return { module: 'trip', kind: PARTICIPANT_ADD_KIND, method: 'POST', path: participantsPath(id), body: { staff_id: staffId } };
}

export function staffRemoveEntry(id: number | string, staffId: string): EnqueueInput {
  return { module: 'trip', kind: PARTICIPANT_REMOVE_KIND, method: 'DELETE', path: `${participantsPath(id)}/staff/${encodeURIComponent(staffId)}` };
}

export function guestRemoveEntry(id: number | string, guestId: number): EnqueueInput {
  return { module: 'trip', kind: PARTICIPANT_REMOVE_KIND, method: 'DELETE', path: `${guestsPath(id)}/${Math.trunc(guestId)}` };
}

export function guestAddEntry(id: number | string, guest: { name: string; organization: string }): EnqueueInput {
  const organization = guest.organization.trim();
  return {
    module: 'trip',
    kind: THIRD_PARTY_ADD_KIND,
    method: 'POST',
    path: guestsPath(id),
    body: organization === '' ? { name: guest.name.trim() } : { name: guest.name.trim(), organization },
  };
}

export function rollCallEntry(id: number | string, body: RollCallBody): EnqueueInput {
  return { module: 'trip', kind: ROLL_CALL_KIND, method: 'POST', path: rollCallPath(id), body };
}

export function departedEntry(id: number | string): EnqueueInput {
  return { module: 'trip', kind: DEPARTED_KIND, method: 'POST', path: `${tripPath(id)}/departed` };
}

export function returnedEntry(id: number | string): EnqueueInput {
  return { module: 'trip', kind: RETURNED_KIND, method: 'POST', path: `${tripPath(id)}/returned` };
}

/** The trip id an entry of this part is about (`/trips/12/...`), or null for a create. */
export function tripIdOfPath(path: string): number | null {
  const match = /^\/trips\/(\d+)(?:\/|$)/.exec(path);
  return match ? Number(match[1]) : null;
}
