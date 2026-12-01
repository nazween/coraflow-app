/**
 * The HOD and HR calls (ATT-08, ATT-09, ATT-10, ATT-13, ATT-14). The sheet itself is read with the core's fetchSheet.
 * Sign, send back and return are online only and each carries an idempotency key. The HR list is a GET; its export is a file.
 */
import { api, isApiError, type CursorMeta, type QueryParams } from '@/lib/api';
import type { ApiFetched } from '@/lib/query';

import { BASE, EXPORT_PDF_MIME, EXPORT_XLSX_MIME, sheetPath } from '../api';
import { parseSummary, type Period, type SheetSummary, type WriteAnswer, parseWriteAnswer } from '../schemas';

export { EXPORT_PDF_MIME, EXPORT_XLSX_MIME };

export const HR_PATH = `${BASE}/hr`;
export const HR_EXPORT_PATH = `${HR_PATH}/export`;

export const NOTE_MAX = 500;
export const NOTE_REQUIRED = 'Write a note for the staff member';
export const NOTE_TOO_LONG = 'The note can be at most 500 characters';
export const ALREADY_HANDLED = 'Someone already handled this sheet';
export const NO_ACCESS = "You don't have access";
export const SIGNED_MESSAGE = 'Signed. The sheet is now with HR.';
export const SENT_BACK_MESSAGE = 'Sent back. The sheet is a draft again.';
export const RETURNED_MESSAGE = 'Returned for correction.';

const UNREADABLE = "We couldn't read that answer. Try again.";
const DEFAULT_PDF_MAX = 40;

export const HR_STATUSES = ['approved', 'submitted', 'draft', 'all'] as const;
export type HrStatus = (typeof HR_STATUSES)[number];

export interface HrFilter {
  period: string;
  department: string | null;
  status: HrStatus;
}

export interface HrQuery {
  period?: string;
  department?: string;
  status?: HrStatus;
}

export interface HrList {
  filter: HrFilter;
  periods: Period[];
  departments: string[];
  bulk_pdf_max: number;
  bulk_pdf_too_big: boolean;
  rows: SheetSummary[];
}

/** A drawing, or the HOD's last signature. Never both. */
export type SignBody = { signature: string } | { use_last: true };

/** What is wrong with a note, or null when it can be sent. The check uses the trimmed note; the screen sends that. */
export function noteProblem(note: string): string | null {
  const trimmed = note.trim();
  if (trimmed === '') return NOTE_REQUIRED;
  if (trimmed.length > NOTE_MAX) return NOTE_TOO_LONG;
  return null;
}

/** The note the server should store: the trimmed text, once noteProblem has allowed it. */
export function noteToSend(note: string): string {
  return note.trim();
}

/** Why the PDF is off. Once a department is picked there is nothing narrower to pick, so it only points to Excel. */
export function pdfCapSentence(max: number, departmentPicked = false): string {
  const count = Number.isFinite(max) && max > 0 ? Math.floor(max) : DEFAULT_PDF_MAX;
  if (departmentPicked) return `One PDF can hold up to ${count} sheets. Use Excel.`;
  return `One PDF can hold up to ${count} sheets. Pick a department, or use Excel.`;
}

/** The list and the export share one query string. Status is sent only for sysadmin, and only when it is not the default. */
export function hrQueryParams(
  filter: { period?: string | null; department?: string | null; status?: string | null },
  includeStatus: boolean,
): HrQuery {
  const query: HrQuery = {};
  if (filter.period) query.period = filter.period;
  if (filter.department) query.department = filter.department;
  if (includeStatus && filter.status && filter.status !== 'approved' && isHrStatus(filter.status)) query.status = filter.status;
  return query;
}

export function isAlreadyHandled(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && error.reason === 'already_handled';
}

export async function signSheet(id: number, body: SignBody, idempotencyKey: string): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(`${sheetPath(id)}/sign`, body, { idempotencyKey });
  return parseWriteAnswer(data);
}

export async function sendBackSheet(id: number, note: string, idempotencyKey: string): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(`${sheetPath(id)}/send-back`, { note }, { idempotencyKey });
  return parseWriteAnswer(data);
}

export async function returnSheet(id: number, note: string, idempotencyKey: string): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(`${sheetPath(id)}/return`, { note }, { idempotencyKey });
  return parseWriteAnswer(data);
}

export async function fetchHrList(query: HrQuery, signal: AbortSignal): Promise<ApiFetched<HrList>> {
  const params: QueryParams = {};
  if (query.period !== undefined) params.period = query.period;
  if (query.department !== undefined) params.department = query.department;
  if (query.status !== undefined) params.status = query.status;
  const { data, meta } = await api.get<unknown, CursorMeta>(HR_PATH, { query: params, signal });
  return { data: parseHrList(data), meta: { ...meta } };
}

export function isHrStatus(value: string): value is HrStatus {
  return (HR_STATUSES as readonly string[]).includes(value);
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null;
}

function readPeriod(raw: unknown): Period | null {
  const body = asRecord(raw);
  if (!body || typeof body.key !== 'string' || body.key === '') return null;
  const label = typeof body.label === 'string' && body.label !== '' ? body.label : body.key;
  const start = typeof body.start === 'string' && body.start !== '' ? body.start : body.key;
  const end = typeof body.end === 'string' ? body.end : '';
  return { key: body.key, label, start, end };
}

function readDepartments(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const name = item.trim();
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

function readStatus(value: unknown): HrStatus {
  return typeof value === 'string' && isHrStatus(value) ? value : 'approved';
}

/** `GET /attendance-sheets/hr`. A row is the summary plus the name and position the HR list shows. */
export function parseHrList(raw: unknown): HrList {
  const body = asRecord(raw);
  if (!body) throw new Error(UNREADABLE);
  const filter = asRecord(body.filter) ?? {};
  const periods: Period[] = [];
  if (Array.isArray(body.periods)) {
    for (const row of body.periods) {
      const period = readPeriod(row);
      if (period && !periods.some((candidate) => candidate.key === period.key)) periods.push(period);
    }
  }
  const period = typeof filter.period === 'string' ? filter.period : (periods[0]?.key ?? '');
  const department = typeof filter.department === 'string' && filter.department.trim() !== '' ? filter.department.trim() : null;
  const max = Number(body.bulk_pdf_max);
  const rows: SheetSummary[] = [];
  if (Array.isArray(body.rows)) {
    for (const row of body.rows) {
      const summary = parseSummary(row);
      if (summary) rows.push(summary);
    }
  }
  return {
    filter: { period, department, status: readStatus(filter.status) },
    periods,
    departments: readDepartments(body.departments),
    bulk_pdf_max: Number.isFinite(max) && max > 0 ? Math.floor(max) : DEFAULT_PDF_MAX,
    bulk_pdf_too_big: body.bulk_pdf_too_big === true,
    rows,
  };
}
