/**
 * The calls of part 2 of the activity module (wave B plan 3.5). Every answer is checked with a zod schema before a screen
 * sees it.
 *
 *   POST   /activities/import                       multipart `file` (csv, txt, xlsx or xls up to 20 MB) -> {imported, failures}
 *   GET    /activities/import/template              a CSV file (`downloadAndShare`)
 *   GET    /activities/{id}/participants            Participant[], newest mark first; 409 conflict `attendance_off`
 *   POST   /activities/{id}/participants            {employee_id} -> 201 Participant (200 with the same row on a repeat)
 *   DELETE /activities/{id}/participants/{pid}      204
 *   GET    /activities/attendee-search?q=           [{id, name, email}], at most 20, from the employees table
 *
 * Marking and removing go through the outbox (`attendance_add`, `attendance_remove`), so they are sent with the entry's id as
 * the Idempotency-Key, wait on the phone while it is offline and are never sent twice. The import is sent at once, with a key
 * of its own that the screen keeps for a retry of the same file, so a lost answer never imports the rows twice.
 */
import { api, getAccessToken, type ApiMeta } from '@/lib/api';
import { appendFile, downloadAndShare, type DownloadAndShareResult, type DownloadProgress, type FormFileSource } from '@/lib/files';
import type { EnqueueInput } from '@/lib/outbox';

import { ACTIVITY_MODULE, BASE, activityPath } from '../api';

import { parseAttendees, parseImportResult, parseParticipants } from './schemas';
import type { Attendee, ImportResult, Participant } from './types';

/** The two outbox kinds of this part, declared in the manifest. */
export const ATTENDANCE_ADD_KIND = 'attendance_add';
export const ATTENDANCE_REMOVE_KIND = 'attendance_remove';

export const IMPORT_PATH = `${BASE}/import`;
export const TEMPLATE_PATH = `${BASE}/import/template`;
export const SEARCH_PATH = `${BASE}/attendee-search`;

/** The name the template gets in the share sheet. The server sends the same name. */
export const TEMPLATE_FILE_NAME = 'activities-template.csv';

/** The most people one search shows. The server never sends more. */
export const ATTENDEE_LIMIT = 20;

/** The path of an activity's marks. */
export function participantsPath(activityId: number): string {
  return `${activityPath(activityId)}/participants`;
}

/** The path of one mark. */
export function participantPath(activityId: number, participantId: number): string {
  return `${participantsPath(activityId)}/${Math.trunc(participantId)}`;
}

/** The sentence of an import answer that is not an import answer. */
export const IMPORT_UNREADABLE = "We couldn't read the answer of the import. Check the calendar before you try again.";

/**
 * POST /activities/import: sends the file as the multipart field `file`. `idempotencyKey` is the one this file was given when it
 * was chosen: sending the same file again with it (after a lost answer) makes the server answer the first import again.
 * Throws an ApiError for a refusal (403, 413, 422, 429) and for no connection; throws a plain Error when the answer is not the
 * shape of an import.
 */
export async function uploadImport(file: FormFileSource, idempotencyKey: string, signal?: AbortSignal): Promise<ImportResult> {
  const form = new FormData();
  appendFile(form, 'file', file);
  const result = await api.upload<unknown>(IMPORT_PATH, form, { idempotencyKey, signal });
  const parsed = parseImportResult(result.data);
  if (!parsed) throw new Error(IMPORT_UNREADABLE);
  return parsed;
}

export interface TemplateDownload {
  onProgress?: (progress: DownloadProgress) => void;
  signal?: AbortSignal;
}

/** GET /activities/import/template, then the share sheet. A failure is a FileError with the server's own sentence. */
export function downloadTemplate({ onProgress, signal }: TemplateDownload = {}): Promise<DownloadAndShareResult> {
  return downloadAndShare({
    url: TEMPLATE_PATH,
    fileName: TEMPLATE_FILE_NAME,
    mime: 'text/csv',
    getToken: getAccessToken,
    title: 'Activities template',
    onProgress,
    signal,
  });
}

/** GET /activities/{id}/participants as the server sent it. Throws an ApiError, among them 409 `attendance_off`. */
export async function fetchParticipantRows(activityId: number, signal?: AbortSignal): Promise<{ data: Participant[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(participantsPath(activityId), { signal });
  return { data: parseParticipants(result.data), meta: result.meta };
}

/** GET /activities/attendee-search?q=: up to 20 employees whose name or e-mail holds the text (the first 20 when it is blank). */
export async function searchAttendees(q: string, signal?: AbortSignal): Promise<Attendee[]> {
  const text = q.trim();
  const result = await api.get<unknown>(SEARCH_PATH, { query: { q: text === '' ? undefined : text.slice(0, 100) }, signal });
  return parseAttendees(result.data).slice(0, ATTENDEE_LIMIT);
}

/** The outbox entry of marking an employee present. */
export function addEntry(activityId: number, employeeId: number): EnqueueInput {
  return {
    module: ACTIVITY_MODULE,
    kind: ATTENDANCE_ADD_KIND,
    method: 'POST',
    path: participantsPath(activityId),
    body: { employee_id: employeeId },
  };
}

/** The outbox entry of taking a mark away. */
export function removeEntry(activityId: number, participantId: number): EnqueueInput {
  return { module: ACTIVITY_MODULE, kind: ATTENDANCE_REMOVE_KIND, method: 'DELETE', path: participantPath(activityId, participantId) };
}
