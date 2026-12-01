/**
 * access.ts: whether the runner may open for an inspection (acceptance 11). Pure.
 *
 * The website decides who may still change an inspection (in progress; or the audit permission "all"; or its inspector or a
 * completer within 120 minutes of the first completion). The app never copies that rule: online it asks
 * `GET /audit/inspections/{id}/access` and does what the answer says, and it keeps the last answer next to the inspection
 * so that a phone with no connection can use it.
 */
import type { Inspection } from '../schemas';
import { auditInstant } from '../dates';

/**
 * The website's correction window (AuditController::CORRECTION_MINUTES): how long after the first completion its inspector, or
 * the person who completed it, may still change a completed inspection. The server alone decides with it; the app only uses
 * it to stop trusting a cached "editable" answer of a completed inspection.
 */
export const CORRECTION_MINUTES = 120;

export const CORRECTION_MINUTES_MS = CORRECTION_MINUTES * 60 * 1000;

/** What the runner route does. */
export type Gate =
  /** Open the runner. */
  | 'open'
  /** Open the report instead: the inspection may no longer be changed. No draft is made. */
  | 'report'
  /** Online, and the answer is on its way. Nothing can be typed until it is in. */
  | 'waiting'
  /** The inspection is gone. */
  | 'missing'
  /** This person may not open CoraAudit. */
  | 'forbidden';

export interface GateInput {
  online: boolean;
  /** Online, and a fresh answer is still on its way. */
  checking: boolean;
  /** The last answer the phone has (kept next to the inspection), and when it was given. */
  cached: { editable: boolean; answeredAt: number } | null;
  /** What the last online ask answered instead of an answer. */
  error: { status?: number; code?: string } | null;
  /** The cached copy of the inspection, for the 120-minute rule. */
  inspection: Inspection | null;
  /** This person holds `audit.all`: a completed inspection may be changed at any time. */
  canEditAll: boolean;
  /** The moment the decision is made for. Left out, the clock is read. */
  now?: number;
}

/** The clock, read only when a decision is made (never while a screen renders on its own). */
function clock(): number {
  return Date.now();
}

/**
 * Decides what the runner route does.
 *
 *  - Online, with an answer in: the answer. `editable: false` opens the report, before anything can be typed.
 *  - Online, still asking: wait for the answer (a cached answer may be old: the 120 minutes may have passed while offline).
 *  - Online, but the ask failed: a 404 or a 403 is final. Anything else (no connection, the server busy) falls through to
 *    the cached answer.
 *  - With a cached answer and no way to ask: `false` opens the report. A cached `true` for a completed inspection is used
 *    only inside the website's 120 minutes since its completion, unless the person holds `audit.all`.
 *  - With no answer at all: open the runner. The server's `409 inspection_locked` on the first save is the safety net
 *    (rejections.ts of the core), which makes the draft read-only and offers the report.
 */
export function decideGate(input: GateInput): Gate {
  const { online, checking, cached, error } = input;

  if (online && error && (error.status === 404 || error.code === 'not_found')) return 'missing';

  if (online && !error) {
    if (checking) return 'waiting';
    if (cached) return cached.editable ? 'open' : 'report';
  }

  if (online && error && !cached && (error.status === 403 || error.code === 'forbidden')) return 'forbidden';

  if (cached && !cached.editable) return 'report';
  if (cached && cached.editable && expired(input, input.now ?? clock())) return 'report';
  return 'open';
}

/**
 * Whether a cached "editable" no longer counts: the inspection is completed, the person does not hold `audit.all`, and the
 * website's correction window (120 minutes after the completion) has closed. `completedAt` is the website's text in Maldives time.
 */
function expired(input: GateInput, now: number): boolean {
  const completed = input.inspection?.status === 'completed' ? auditInstant(input.inspection.completed_at) : null;
  if (completed === null || input.canEditAll) return false;
  return completed + CORRECTION_MINUTES_MS <= now;
}
