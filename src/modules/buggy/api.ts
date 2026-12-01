/**
 * The calls of the buggy module (wave B plan 3.7). Every answer is checked with a zod schema before a screen sees it.
 *
 *   GET   /buggy-requests?status=&cursor=   a cursor-paged list: managers see every request, everyone else their own;
 *                                           meta.counts holds the six numbers of the chips
 *   GET   /buggy-requests/{id}              one request; a manager's answer also holds `assignees`
 *   POST  /buggy-requests                   a new request (buggy.request); 409 active_request_exists; 429
 *   POST  /buggy-requests/{id}/cancel       cancel while pending or assigned; 409 in_progress
 *   PATCH /buggy-requests/{id}              a manager's update: status, assignee, notes; 409 active_request_exists
 *
 * Reads go straight to the client. The three writes are never sent from a screen: they are entries of the outbox (`createEntry`,
 * `cancelEntry`, `updateEntry` build them), so a write made without a connection waits on the phone, and a lost answer never
 * makes a second request, WhatsApp message or e-mail to the maintenance team (the entry id is the Idempotency-Key).
 */
import { api, type CursorMeta } from '@/lib/api';
import type { EnqueueInput } from '@/lib/outbox';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { parseRequest, parseRequests } from './schemas';
import type { BuggyRequest, CreateBody, StatusFilter, UpdateBody } from './types';

export const BUGGY_MODULE = 'buggy';
export const BASE = '/buggy-requests';

export const CREATE_KIND = 'create';
export const CANCEL_KIND = 'cancel';
export const UPDATE_KIND = 'update';

/** How many requests one page asks for. */
export const PAGE_SIZE = 25;
/** How many requests the Inbox section shows before "See all". */
export const INBOX_ROWS = 3;

const UNREADABLE = "We couldn't read that answer. Try again.";

/** One page of requests. `cursor` is undefined for the first page. The meta keeps `counts` as it came (see `parseCounts`). */
export async function fetchRequests(
  status: StatusFilter,
  cursor: string | undefined,
  signal: AbortSignal,
  limit: number = PAGE_SIZE,
): Promise<ApiFetched<BuggyRequest[], CursorPageMeta>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(BASE, {
    query: { status: status === 'all' ? undefined : status, cursor, limit },
    signal,
  });
  return { data: parseRequests(data), meta: { ...meta } };
}

export async function fetchRequest(id: number | string, signal: AbortSignal): Promise<ApiFetched<BuggyRequest>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/${id}`, { signal });
  const request = parseRequest(data);
  if (!request) throw new Error(UNREADABLE);
  return { data: request, meta };
}

/** The first pending requests, for the Inbox section. */
export async function fetchPendingRequests(signal: AbortSignal): Promise<ApiFetched<BuggyRequest[], CursorPageMeta>> {
  return fetchRequests('pending', undefined, signal, INBOX_ROWS);
}

// ---------------------------------------------------------------------------------------------------------
// Writes, as outbox entries
// ---------------------------------------------------------------------------------------------------------

export function createEntry(body: CreateBody): EnqueueInput {
  return { module: BUGGY_MODULE, kind: CREATE_KIND, method: 'POST', path: BASE, body };
}

export function cancelEntry(id: number): EnqueueInput {
  return { module: BUGGY_MODULE, kind: CANCEL_KIND, method: 'POST', path: `${BASE}/${id}/cancel` };
}

export function updateEntry(id: number, body: UpdateBody): EnqueueInput {
  return { module: BUGGY_MODULE, kind: UPDATE_KIND, method: 'PATCH', path: `${BASE}/${id}`, body };
}
