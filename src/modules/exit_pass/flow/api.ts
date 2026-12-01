/**
 * The calls of part 2 (wave B plan 3.1):
 *
 *   GET  /exit-passes/approvals?status=&q=&department[]=&transfer_mode=&leave_type=&departure_date=&return_date=&cursor=
 *   GET  /exit-passes/security              the passes that are ready for the gate today
 *   GET  /exit-passes/departures/today      everyone leaving today, with `meta.summary`
 *   GET  /exit-passes/{id}/verify           what a scan means: {result, message, pass}, always a 200
 *   GET  /exit-passes/counts                {approvals_pending, mine_open, gate_ready}
 *   POST /exit-passes/{id}/approve          \
 *   POST /exit-passes/{id}/reject           |  never sent from a screen: outbox entries (`approveEntry` and the others build them)
 *   POST /exit-passes/{id}/security/approve |
 *   POST /exit-passes/{id}/security/reject  /
 *
 * Reads go straight to the client and are checked before a screen sees them. The four writes are outbox entries, so a decision made
 * without a connection waits on the phone and a lost answer never repeats it (the entry id is the Idempotency-Key).
 */
import { api, type CursorMeta } from '@/lib/api';
import type { EnqueueInput } from '@/lib/outbox';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { BASE, EXIT_PASS_MODULE, PAGE_SIZE } from '../api';
import { parsePass, parsePasses } from '../schemas';
import type { ExitPass } from '../types';
import { normalizeFilters } from './keys';
import { parseApprovalsMeta, parseCounts, parseDeparturesMeta, parsePagingMeta, parseVerify } from './schemas';
import type { ApprovalFilters, ApprovalsMeta, DeparturesMeta, FlowCounts, VerifyResult } from './types';

export const APPROVE_KIND = 'approve';
export const REJECT_KIND = 'reject';
export const SECURITY_APPROVE_KIND = 'security_approve';
export const SECURITY_REJECT_KIND = 'security_reject';

/** The longest reason the server takes: 1000 characters from an approver, 255 from the gate. */
export const REJECT_REASON_MAX = 1000;
export const GATE_REASON_MAX = 255;

/** One page of an approvals list. `cursor` is undefined for the first page. */
export async function fetchApprovals(
  filters: ApprovalFilters,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<ApiFetched<ExitPass[], ApprovalsMeta>> {
  const wanted = normalizeFilters(filters);
  const { data, meta } = await api.get<unknown, CursorMeta>(`${BASE}/approvals`, {
    query: {
      status: wanted.status,
      q: wanted.q,
      department: wanted.department,
      transfer_mode: wanted.transfer_mode,
      leave_type: wanted.leave_type,
      departure_date: wanted.departure_date,
      return_date: wanted.return_date,
      cursor,
      limit: PAGE_SIZE,
    },
    signal,
  });
  return { data: parsePasses(data), meta: parseApprovalsMeta(meta) };
}

/** One page of the passes that are ready for the gate today. */
export async function fetchGate(cursor: string | undefined, signal: AbortSignal): Promise<ApiFetched<ExitPass[], CursorPageMeta>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(`${BASE}/security`, { query: { cursor, limit: PAGE_SIZE }, signal });
  return { data: parsePasses(data), meta: parsePagingMeta(meta) };
}

/** One page of everyone leaving today, with the four summary numbers. */
export async function fetchDepartures(cursor: string | undefined, signal: AbortSignal): Promise<ApiFetched<ExitPass[], DeparturesMeta>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(`${BASE}/departures/today`, { query: { cursor, limit: PAGE_SIZE }, signal });
  return { data: parsePasses(data), meta: parseDeparturesMeta(meta) };
}

/** What a scan means. A network failure or a non-200 throws (the screen says it could not check). */
export async function fetchVerify(id: number, signal?: AbortSignal): Promise<VerifyResult> {
  const { data } = await api.get<unknown>(`${BASE}/${id}/verify`, { signal });
  return parseVerify(data);
}

export async function fetchCounts(signal: AbortSignal): Promise<ApiFetched<FlowCounts>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/counts`, { signal });
  return { data: parseCounts(data), meta };
}

// ---------------------------------------------------------------------------------------------------------
// Writes, as outbox entries
// ---------------------------------------------------------------------------------------------------------

/** Cuts a reason to what the server takes, so a long note is never refused after the Undo window is over. */
export function limitReason(reason: string, max: number): string {
  const text = reason.trim();
  return text.length <= max ? text : text.slice(0, max).trimEnd();
}

/**
 * An approver's decision. It has no `notBefore` here: `useUndoableAction` adds the end of the 5 seconds of Undo. The gate's entries
 * below never wait: the guard does not.
 */
export function approveEntry(id: number): EnqueueInput {
  return { module: EXIT_PASS_MODULE, kind: APPROVE_KIND, method: 'POST', path: `${BASE}/${id}/approve` };
}

export function rejectEntry(id: number, reason: string): EnqueueInput {
  return { module: EXIT_PASS_MODULE, kind: REJECT_KIND, method: 'POST', path: `${BASE}/${id}/reject`, body: { reason: limitReason(reason, REJECT_REASON_MAX) } };
}

export function securityApproveEntry(id: number): EnqueueInput {
  return { module: EXIT_PASS_MODULE, kind: SECURITY_APPROVE_KIND, method: 'POST', path: `${BASE}/${id}/security/approve` };
}

export function securityRejectEntry(id: number, reason: string): EnqueueInput {
  return {
    module: EXIT_PASS_MODULE,
    kind: SECURITY_REJECT_KIND,
    method: 'POST',
    path: `${BASE}/${id}/security/reject`,
    body: { reason: limitReason(reason, GATE_REASON_MAX) },
  };
}

/** The pass id inside an entry's path: `/exit-passes/12/approve`, `/exit-passes/12/security/reject`. */
export function passIdOfEntryPath(path: string): number | null {
  const match = /^\/exit-passes\/(\d+)\/(?:security\/)?(?:approve|reject)$/.exec(path);
  return match ? Number(match[1]) : null;
}

/** A pass out of an answer (the handlers use it), or null. */
export function passOfAnswer(data: unknown): ExitPass | null {
  return parsePass(data);
}
