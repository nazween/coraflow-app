/**
 * The types of the approvals and the gate (wave B plan 3.1, part 2 of the exit pass module). A pass itself is part 1's `ExitPass`.
 * The field names are the API's own, so what the server sends, what the cache holds and what a screen reads share one spelling.
 */
import type { CursorPageMeta } from '@/lib/query';

import type { ExitPass } from '../types';

/** The three lists of the approvals screen, as the server's `status` parameter spells them. */
export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** What the approvals list is narrowed by. An empty or missing field is "any". It is part of the list's query key. */
export interface ApprovalFilters {
  status: ApprovalStatus;
  /** Part of a name, a staff ID or a pass number. */
  q?: string;
  /** One or more departments of the traveller; the server answers `whereIn`. */
  department?: string[];
  /** `Boat` or `Seaplane/Domestic`. */
  transfer_mode?: string;
  leave_type?: string;
  /** "YYYY-MM-DD": the day the traveller leaves. */
  departure_date?: string;
  /** "YYYY-MM-DD": the day the traveller comes back. */
  return_date?: string;
}

/** The `meta` of an approvals page. `counts.pending` is always the caller's unfiltered number; `filters` is on the first page only. */
export interface ApprovalsMeta extends CursorPageMeta {
  counts: { pending: number | null };
  filters: { departments: string[] };
}

/** What a verify answer says about a scanned pass. A word a newer server adds is read as `unknown`. */
export const VERIFY_RESULTS = [
  'ready',
  'not_today',
  'expired',
  'approval_pending',
  'rejected',
  'gate_rejected',
  'already_cleared',
  'not_found',
] as const;
export type VerifyResultCode = (typeof VERIFY_RESULTS)[number] | 'unknown';

/** `GET /exit-passes/{id}/verify`: always a 200, the result is in the body. */
export interface VerifyResult {
  result: VerifyResultCode;
  /** The server's own sentence for the guard; empty when it sent none. */
  message: string;
  pass: ExitPass | null;
}

/** The pills at the top of Today's departures. */
export interface DeparturesSummary {
  ready: number;
  cleared: number;
  stopped: number;
  waiting: number;
}

/** The `meta` of the departures page. */
export interface DeparturesMeta extends CursorPageMeta {
  summary: DeparturesSummary | null;
}

/** `GET /exit-passes/counts`: 0 where the person may not see the number. */
export interface FlowCounts {
  approvals_pending: number;
  mine_open: number;
  gate_ready: number;
}

/** What the gate did with a pass: it let the person through, or stopped them. */
export type GateDecision = 'cleared' | 'gate_rejected';

/** What an approver did with a pass that is still in its 5 seconds of Undo. */
export type ApproverDecision = 'approve' | 'reject';
