/**
 * What the approvals and gate endpoints answer, checked before a screen sees it. As in part 1 the answers are read tolerantly: a
 * missing count is "unknown" (null), a missing list of departments is none, a result word the app does not know is `unknown`, and
 * a pass that cannot be read is left out.
 */
import { parsePass } from '../schemas';
import {
  VERIFY_RESULTS,
  type ApprovalsMeta,
  type DeparturesMeta,
  type DeparturesSummary,
  type FlowCounts,
  type VerifyResult,
  type VerifyResultCode,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
}

function whole(value: unknown): number {
  return count(value) ?? 0;
}

/** The paging keys of a meta, kept as they are. */
function paging(meta: unknown): { next_cursor?: string | number | null; has_more?: boolean } {
  if (!isRecord(meta)) return {};
  const out: { next_cursor?: string | number | null; has_more?: boolean } = {};
  if ('next_cursor' in meta) {
    const cursor = meta.next_cursor;
    out.next_cursor = typeof cursor === 'string' || typeof cursor === 'number' ? cursor : null;
  }
  if (typeof meta.has_more === 'boolean') out.has_more = meta.has_more;
  return out;
}

/** The meta of an approvals page: the paging, the unfiltered pending count and the departments of the caller's scope. */
export function parseApprovalsMeta(meta: unknown): ApprovalsMeta {
  const body = isRecord(meta) ? meta : {};
  const counts = isRecord(body.counts) ? body.counts : {};
  const filters = isRecord(body.filters) ? body.filters : {};
  const departments = Array.isArray(filters.departments)
    ? [...new Set(filters.departments.filter((name): name is string => typeof name === 'string' && name.trim() !== ''))]
    : [];
  return { ...paging(meta), counts: { pending: count(counts.pending) }, filters: { departments } };
}

function summaryOf(raw: unknown): DeparturesSummary | null {
  if (!isRecord(raw)) return null;
  return { ready: whole(raw.ready), cleared: whole(raw.cleared), stopped: whole(raw.stopped), waiting: whole(raw.waiting) };
}

/** The meta of a departures page: the paging and the four numbers. */
export function parseDeparturesMeta(meta: unknown): DeparturesMeta {
  const body = isRecord(meta) ? meta : {};
  return { ...paging(meta), summary: summaryOf(body.summary) };
}

/** The meta of a plain list page (the gate's ready list): the paging only. */
export function parsePagingMeta(meta: unknown): { next_cursor?: string | number | null; has_more?: boolean } {
  return paging(meta);
}

/** `GET /exit-passes/counts`. A missing number is 0. */
export function parseCounts(raw: unknown): FlowCounts {
  const body = isRecord(raw) ? raw : {};
  return { approvals_pending: whole(body.approvals_pending), mine_open: whole(body.mine_open), gate_ready: whole(body.gate_ready) };
}

/** The result word of a verify answer, or `unknown`. */
export function normalizeResult(value: unknown): VerifyResultCode {
  return (VERIFY_RESULTS as readonly unknown[]).includes(value) ? (value as VerifyResultCode) : 'unknown';
}

/** `GET /exit-passes/{id}/verify`. */
export function parseVerify(raw: unknown): VerifyResult {
  const body = isRecord(raw) ? raw : {};
  return {
    result: normalizeResult(body.result),
    message: typeof body.message === 'string' ? body.message.trim() : '',
    pass: body.pass ? parsePass(body.pass) : null,
  };
}
