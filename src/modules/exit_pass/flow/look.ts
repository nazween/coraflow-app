/**
 * How part 2 words and draws things: the line under the approvals title, the pill of a pass in today's list, and what each answer
 * of a scan looks like. Plain data, so a screen is a table lookup.
 */
import type { StatusPillProps } from '@/features/workflow';
import type { IconCircleTone, IconName } from '@/ui';

import type { PassStage } from '../types';
import type { ApprovalStatus, DeparturesSummary, VerifyResultCode } from './types';

// ---------------------------------------------------------------------------------------------------------
// The approvals screen
// ---------------------------------------------------------------------------------------------------------

export const HINT_HOD = 'You approve first, then HR, then Security at the jetty.';
export const HINT_HR = 'The department has approved. After you, Security checks at the jetty.';
export const HINT_ADMIN = 'Passes waiting at any step.';

/** The Human Resources department as the portal spells it (an "HR HOD" is role HOD in this department). */
const HR_DEPARTMENT = 'human resources';

/**
 * The hint under the segmented control, worded for the caller's step: an HOD approves first, the HR head approves after the
 * department, and an Admin sees every step.
 */
export function approvalsHint(role: string | null | undefined, department: string | null | undefined): string {
  const who = (role ?? '').trim().toLowerCase();
  if (who === 'admin' || who === 'super admin') return HINT_ADMIN;
  if (who === 'hod' && (department ?? '').trim().toLowerCase() === HR_DEPARTMENT) return HINT_HR;
  return HINT_HOD;
}

/** "3 waiting for you · Front Office", leaving out what is not known. */
export function approvalsSubtitle(pending: number | null, department: string | null | undefined): string {
  return [pending === null ? null : `${pending} waiting for you`, department?.trim() || null].filter((part): part is string => part !== null).join(' · ');
}

export const STATUS_LABELS: Record<ApprovalStatus, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

export interface EmptyWords {
  title: string;
  message: string;
  icon: IconName;
}

/** What each list says when it has no rows. `narrowed` is true while a search or a filter is on: the list may not be empty at all. */
export function approvalsEmpty(status: ApprovalStatus, narrowed: boolean): EmptyWords {
  if (narrowed) return { title: 'No passes match', message: 'Try a different search, or clear the filters.', icon: 'search' };
  switch (status) {
    case 'pending':
      return { title: 'All caught up', message: 'New exit passes from your team will appear here.', icon: 'check' };
    case 'approved':
      return { title: 'Nothing approved yet', message: 'Passes you approve will show here.', icon: 'check-circle' };
    case 'rejected':
      return { title: 'Nothing rejected', message: 'Passes you reject will show here.', icon: 'x-circle' };
  }
}

// ---------------------------------------------------------------------------------------------------------
// Today's departures
// ---------------------------------------------------------------------------------------------------------

type PillLook = Pick<StatusPillProps, 'tone' | 'icon' | 'label'>;

/** The pill of a pass in today's list, in the gate's words: ready, let through, stopped, waiting for approval. */
export const DEPARTURE_STATUS: Record<PassStage, PillLook> = {
  approved: { tone: 'teal', icon: 'check', label: 'Ready' },
  cleared: { tone: 'lagoon', icon: 'boat', label: 'Let through' },
  returned: { tone: 'grey', icon: 'door-in', label: 'Back on the island' },
  gate_rejected: { tone: 'danger', icon: 'alert', label: 'Stopped' },
  rejected: { tone: 'danger', icon: 'x', label: 'Rejected' },
  hod_pending: { tone: 'sky', icon: 'clock', label: 'Waiting for approval' },
  hr_pending: { tone: 'sky', icon: 'clock', label: 'Waiting for approval' },
  unknown: { tone: 'grey', icon: 'clock', label: 'Pending' },
};

export function departureStatus(stage: PassStage): PillLook {
  return DEPARTURE_STATUS[stage] ?? DEPARTURE_STATUS.unknown;
}

export interface SummaryPill extends PillLook {
  key: keyof DeparturesSummary;
  count: number;
}

/** The four pills at the top of Today: ready, let through, stopped, waiting. */
export function summaryPills(summary: DeparturesSummary): SummaryPill[] {
  return [
    { key: 'ready', count: summary.ready, tone: 'teal', icon: 'check', label: 'Ready' },
    { key: 'cleared', count: summary.cleared, tone: 'lagoon', icon: 'boat', label: 'Let through' },
    { key: 'stopped', count: summary.stopped, tone: 'danger', icon: 'alert', label: 'Stopped' },
    { key: 'waiting', count: summary.waiting, tone: 'sky', icon: 'clock', label: 'Waiting' },
  ];
}

// ---------------------------------------------------------------------------------------------------------
// A scan
// ---------------------------------------------------------------------------------------------------------

export interface ResultLook {
  icon: IconName;
  tone: IconCircleTone;
  /** The headline of the card. */
  title: string;
  /** The sentence used when the server sent none. */
  sentence: string;
}

/**
 * What each answer of a verify looks like: an icon, a headline and a sentence (the server's own sentence wins when it sends one).
 * Only `ready` has buttons. The icons differ so that a result is not told by colour alone.
 */
export const RESULT_LOOK: Record<VerifyResultCode, ResultLook> = {
  ready: { icon: 'check-circle', tone: 'teal', title: 'Ready to go', sentence: 'This pass is approved for today.' },
  not_today: { icon: 'cal', tone: 'sand', title: 'Not today', sentence: 'This pass is not for today.' },
  expired: { icon: 'history', tone: 'sand', title: 'Expired', sentence: 'This pass has expired.' },
  approval_pending: { icon: 'clock', tone: 'sky', title: 'Waiting for approval', sentence: 'This pass has not been fully approved yet.' },
  rejected: { icon: 'x-circle', tone: 'sand', title: 'Rejected', sentence: 'This pass was rejected.' },
  gate_rejected: { icon: 'shield', tone: 'sand', title: 'Stopped at the gate', sentence: 'Security has already stopped this pass.' },
  already_cleared: { icon: 'door-in', tone: 'fill', title: 'Already checked', sentence: 'This pass has already been used.' },
  not_found: { icon: 'search', tone: 'fill', title: 'Pass not found', sentence: "We couldn't find a pass with that number." },
  unknown: { icon: 'alert', tone: 'sand', title: "Couldn't check this pass", sentence: "We couldn't tell what this pass means. Try again." },
};

export function resultLook(code: VerifyResultCode): ResultLook {
  return RESULT_LOOK[code] ?? RESULT_LOOK.unknown;
}

/** The gate's buttons are 56 pt high: a guard presses them with a thumb, in daylight, and the next person is already waiting. */
export const GATE_BUTTON_HEIGHT = 56;

export const OFFLINE_SAVED_SENTENCE = 'Saved on this phone. It will be sent when the connection is back.';
