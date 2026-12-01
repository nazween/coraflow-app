/**
 * The calls of the Reviews module. Every read and write goes to the path of its parity row (wave C, section 12), on top of
 * the app's API client (`@/lib/api`), and every answer is checked by `schemas.ts` before a screen sees it.
 *
 *   fetchLog(signal)                    GET    /ta-mentions                  the month to start on, five newest batches
 *   fetchEmployees(q, signal)           GET    /ta-mentions/employees?q=     up to 50 people for the picker
 *   fetchMine(signal)                   GET    /ta-mentions/mine             the signed-in person's mentions
 *   fetchCurrent(signal)                GET    /ta-mentions/current          their running-period total
 *   fetchBatchPage(page, signal)        GET    /ta-mentions/batches?page=    20 batches, as a cursor page
 *   fetchBatch(id, signal)              GET    /ta-mentions/batches/{id}     one batch with its entries
 *   createBatch(body, key)              POST   /ta-mentions                  a new batch (Idempotency-Key required)
 *   updateBatch(id, body, key)          PATCH  /ta-mentions/batches/{id}     the same body, replacing the batch
 *   deleteBatch(id, key)                DELETE /ta-mentions/batches/{id}     the batch and its feed post (key required)
 *
 * A create posts to the staff feed and tells all staff, so the caller passes the key of its own attempt: a save whose
 * answer was lost is sent again under the same key and the server makes one batch, not two. Without a key the client
 * makes one for the call.
 */
import { api } from '@/lib/api';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import {
  parseBatchAnswer,
  parseBatchDetail,
  parseBatchPage,
  parseCurrent,
  parseEmployees,
  parseLog,
  parseMine,
  type BatchBody,
  type BatchDetail,
  type BatchSummary,
  type CurrentAnswer,
  type Employee,
  type LogAnswer,
  type MineAnswer,
} from './schemas';

/** The path of every call, under the API base (`/api/v1`). */
const BASE = '/ta-mentions';
/** The page size of the website's list. */
export const PAGE_SIZE = 20;
/** All the server reads of the search text. */
export const MAX_SEARCH_LENGTH = 100;

/** What a fetcher of a query answers: the payload and an empty `meta`, as the query layer stores it. */
export function envelope<T>(data: T): ApiFetched<T> {
  return { data };
}

/** The meta of one page of batches: the server's page numbers, and the cursor the query layer pages by. */
export interface BatchPageMeta extends CursorPageMeta {
  page: number;
  per_page: number;
  total?: number;
  /** The next page number as text, or null on the last page. */
  next_cursor: string | null;
  has_more: boolean;
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

/** TA-01: the month the form starts on, and the five newest batches. Needs the right to log. */
export async function fetchLog(signal?: AbortSignal): Promise<LogAnswer> {
  const { data } = await api.get<unknown>(BASE, { signal });
  return parseLog(data);
}

/** TA-02: the people the picker offers, by name, staff code or department. All of them, first 50, when `q` is blank. */
export async function fetchEmployees(q: string, signal?: AbortSignal): Promise<Employee[]> {
  const term = q.trim().slice(0, MAX_SEARCH_LENGTH);
  const { data } = await api.get<unknown>(`${BASE}/employees`, { query: term === '' ? undefined : { q: term }, signal });
  return parseEmployees(data);
}

/** TA-03: the signed-in person's mentions: by month, their history, and their total in the running period. */
export async function fetchMine(signal?: AbortSignal): Promise<MineAnswer> {
  const { data } = await api.get<unknown>(`${BASE}/mine`, { signal });
  return parseMine(data);
}

/** TA-04: the signed-in person's total in the running period. A small answer, for the first paint of My mentions. */
export async function fetchCurrent(signal?: AbortSignal): Promise<CurrentAnswer> {
  const { data } = await api.get<unknown>(`${BASE}/current`, { signal });
  return parseCurrent(data);
}

/**
 * TA-05: one page of batches, `page` from 1. The server pages by number; the query layer pages by cursor, so the answer's
 * meta gets a `next_cursor` that holds the next page number (or null on the last page) and `has_more` to match. Without a
 * total, a full page is taken to mean that another one may be behind it.
 */
export async function fetchBatchPage(page: number, signal?: AbortSignal): Promise<ApiFetched<BatchSummary[], BatchPageMeta>> {
  const { data, meta } = await api.get<unknown, BatchPageMeta>(`${BASE}/batches`, { query: { page }, signal });
  const items = parseBatchPage(data);

  const shown = typeof meta.page === 'number' && meta.page >= 1 ? meta.page : page;
  const perPage = typeof meta.per_page === 'number' && meta.per_page >= 1 ? meta.per_page : PAGE_SIZE;
  const more = typeof meta.total === 'number' ? shown * perPage < meta.total : items.length >= perPage;
  return { data: items, meta: { ...meta, page: shown, per_page: perPage, next_cursor: more ? String(shown + 1) : null, has_more: more } };
}

/** The page a cursor names; the first when there is none. A cursor that is not a whole number from 1 is the first page too. */
export function pageOf(cursor: string | undefined): number {
  const page = cursor === undefined ? 1 : Number(cursor);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** TA-06: one batch with its ranked entries. Needs the right to log. */
export async function fetchBatch(id: string | number, signal?: AbortSignal): Promise<BatchDetail> {
  const { data } = await api.get<unknown>(`${BASE}/batches/${encodeURIComponent(String(id))}`, { signal });
  return parseBatchDetail(data);
}

// ---------------------------------------------------------------------------------------------------------
// Writes (online only: they go straight to the server, never through the outbox)
// ---------------------------------------------------------------------------------------------------------

/** TA-02: a new batch. It posts to the staff feed and tells all staff. The answer is the batch the server made. */
export async function createBatch(body: BatchBody, idempotencyKey?: string): Promise<BatchDetail> {
  const { data } = await api.post<unknown>(BASE, body, { idempotencyKey });
  return parseBatchAnswer(data);
}

/** TA-07: an edit. The body is the same as a create and replaces the batch; its feed post is changed in place. */
export async function updateBatch(id: string | number, body: BatchBody, idempotencyKey?: string): Promise<BatchDetail> {
  const { data } = await api.patch<unknown>(`${BASE}/batches/${encodeURIComponent(String(id))}`, body, { idempotencyKey });
  return parseBatchAnswer(data);
}

/** TA-08: a delete. The batch, its entries and its feed post go together; the server answers 204 and nothing else. */
export async function deleteBatch(id: string | number, idempotencyKey?: string): Promise<void> {
  await api.delete(`${BASE}/batches/${encodeURIComponent(String(id))}`, { idempotencyKey });
}
