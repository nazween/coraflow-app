/**
 * The calls of the attendance module (wave C plan section 7, parity rows ATT-01 to ATT-07, ATT-11 and ATT-12). Every answer is checked
 * with a zod schema before a screen sees it. The review task (HOD and HR) imports this file and never edits it.
 *
 *   GET   /attendance-sheets                       the person's sheets and the sections their role adds
 *   GET   /attendance-sheets/new?for=              the periods on offer; `for` is sysadmin's staff ID
 *   POST  /attendance-sheets                       start a sheet: 201 {sheet}, or 200 with the sheet that already exists
 *   GET   /attendance-sheets/{id}                  one sheet
 *   PATCH /attendance-sheets/{id}                  save days and usual times: an outbox entry (kind sheet.save), never sent from a screen
 *   POST  /attendance-sheets/{id}/signature        redraw the staff signature of a draft
 *   POST  /attendance-sheets/{id}/submit           send a draft to the HOD (an HOD's own sheet goes straight to HR)
 *   POST  /attendance-sheets/{id}/withdraw         take a submitted sheet back to a draft
 *   GET   /attendance-sheets/{id}/signature/{who}  the PNG (staff or hod): loaded by expo-image with the bearer, never cached
 *   GET   /attendance-sheets/{id}/export?format=   xlsx or pdf: ExportButton
 *
 * Everything except the autosave needs the server's latest word, so it is online only. The autosave is the one write that may wait
 * on the phone (`saveEntry`).
 */
import { env } from '@/env';
import { api, authHeaders, type CursorMeta } from '@/lib/api';
import type { EnqueueInput } from '@/lib/outbox';
import type { ApiFetched } from '@/lib/query';

import {
  parseNewForm,
  parseSheet,
  parseSheetList,
  parseWriteAnswer,
  type CreateBody,
  type NewSheetForm,
  type Sheet,
  type SheetList,
  type WriteAnswer,
} from './schemas';
import { buildPatchBody, type SheetChanges } from './sheets/diff';

export const ATTENDANCE_MODULE = 'attendance';
export const BASE = '/attendance-sheets';

/** The outbox kind of the autosave. */
export const SHEET_SAVE_KIND = 'sheet.save';

const UNREADABLE = "We couldn't read that answer. Try again.";

export const sheetPath = (id: number | string) => `${BASE}/${id}`;

export async function fetchSheets(signal: AbortSignal): Promise<ApiFetched<SheetList>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(BASE, { signal });
  return { data: parseSheetList(data), meta: { ...meta } };
}

/** The new-sheet form. `forStaffId` is sysadmin's choice; for everybody else the server ignores it, so it is left out. */
export async function fetchNewForm(forStaffId: string | null, signal: AbortSignal): Promise<ApiFetched<NewSheetForm>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(`${BASE}/new`, {
    query: { for: forStaffId ? forStaffId : undefined },
    signal,
  });
  return { data: parseNewForm(data), meta: { ...meta } };
}

export async function fetchSheet(id: number | string, signal: AbortSignal): Promise<ApiFetched<Sheet>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(sheetPath(id), { signal });
  const sheet = parseSheet(data);
  if (!sheet) throw new Error(UNREADABLE);
  return { data: sheet, meta: { ...meta } };
}

/**
 * Starts a sheet. `idempotencyKey` is kept by the screen across tries of the same request, so a lost answer never makes a second
 * sheet (the server answers a second tap with the sheet that exists anyway).
 */
export async function createSheet(body: CreateBody, idempotencyKey?: string): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(BASE, body, { idempotencyKey });
  return parseWriteAnswer(data);
}

export async function redrawSignature(id: number, signature: string): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(`${sheetPath(id)}/signature`, { signature });
  return parseWriteAnswer(data);
}

export async function submitSheet(id: number): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(`${sheetPath(id)}/submit`, {});
  return parseWriteAnswer(data);
}

export async function withdrawSheet(id: number): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(`${sheetPath(id)}/withdraw`, {});
  return parseWriteAnswer(data);
}

/** The outbox entry of the autosave: the changes of one sheet as the body of its PATCH. Null when there is nothing to send. */
export function saveEntry(id: number, changes: SheetChanges): EnqueueInput | null {
  const body = buildPatchBody(changes);
  return body ? { module: ATTENDANCE_MODULE, kind: SHEET_SAVE_KIND, method: 'PATCH', path: sheetPath(id), body } : null;
}

/** The sheet id at the end of an entry's path (`/attendance-sheets/12`), or null. */
export function sheetIdOfPath(path: string): number | null {
  const match = /^\/attendance-sheets\/(\d+)$/.exec(path);
  return match ? Number(match[1]) : null;
}

export type SignatureOf = 'staff' | 'hod';

/** The absolute URL of a signature picture. */
export function signatureUrl(id: number, which: SignatureOf): string {
  return `${env.apiBase}${sheetPath(id)}/signature/${which}`;
}

/**
 * The `source` of an `expo-image` for one signature: the URL and the person's own bearer. The image library fetches it, not the API
 * client, so the headers come from `authHeaders`. Show it with `cachePolicy="none"`: a signature is never written to the disk cache.
 */
export async function signatureSource(id: number, which: SignatureOf): Promise<{ uri: string; headers: Record<string, string> }> {
  return { uri: signatureUrl(id, which), headers: await authHeaders() };
}

/** The file name a shared export gets: the period, never a person's name. */
export function exportFileName(sheet: Pick<Sheet, 'period'>, format: 'pdf' | 'xlsx'): string {
  return `Attendance sheet ${sheet.period.start} to ${sheet.period.end}.${format}`;
}

export const EXPORT_PDF_MIME = 'application/pdf';
export const EXPORT_XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
