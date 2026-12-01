/**
 * What each stage of a pass looks like, and the approval route of a pass as the workflow kit draws it.
 */
import type { Step, StatusPillProps } from '@/features/workflow';
import type { IconName } from '@/ui';

import type { ExitPass, PassStage, PassStep, RouteKey, RouteState } from './types';
import { ROUTE_KEYS } from './types';

export type StageLook = Pick<StatusPillProps, 'tone' | 'icon' | 'label'>;

/**
 * The pill of each stage. A status is never colour alone: every one has an icon and a word. Waiting is sky (nothing for the
 * traveller to do), approved and left are teal, a refusal is danger.
 */
export const STAGE_STATUS: Record<PassStage, StageLook> = {
  hod_pending: { tone: 'sky', icon: 'clock', label: 'Waiting for HOD' },
  hr_pending: { tone: 'sky', icon: 'clock', label: 'Waiting for HR' },
  approved: { tone: 'teal', icon: 'check', label: 'Approved' },
  cleared: { tone: 'teal', icon: 'boat', label: 'Left the island' },
  returned: { tone: 'grey', icon: 'door-in', label: 'Back on the island' },
  rejected: { tone: 'danger', icon: 'x', label: 'Rejected' },
  gate_rejected: { tone: 'danger', icon: 'alert', label: 'Stopped at the gate' },
  unknown: { tone: 'grey', icon: 'clock', label: 'Pending' },
};

export function stageStatus(stage: PassStage): StageLook {
  return STAGE_STATUS[stage] ?? STAGE_STATUS.unknown;
}

export const ROUTE_LABELS: Record<RouteKey, string> = {
  hod: 'Head of department',
  hr: 'Human Resources',
  security: 'Security at the jetty',
};

/** The dot of a step that has not been done: a person, a group, a shield. */
export const ROUTE_ICONS: Record<RouteKey, IconName> = {
  hod: 'me',
  hr: 'people',
  security: 'shield',
};

/**
 * Where each step is for a stage, for a pass whose answer carries no `steps` (an older server). The server's own list wins when
 * it has one.
 */
const STATES_BY_STAGE: Record<PassStage, Record<RouteKey, RouteState>> = {
  hod_pending: { hod: 'now', hr: 'waiting', security: 'waiting' },
  hr_pending: { hod: 'done', hr: 'now', security: 'waiting' },
  approved: { hod: 'done', hr: 'done', security: 'now' },
  cleared: { hod: 'done', hr: 'done', security: 'done' },
  returned: { hod: 'done', hr: 'done', security: 'done' },
  rejected: { hod: 'rejected', hr: 'waiting', security: 'waiting' },
  gate_rejected: { hod: 'done', hr: 'done', security: 'rejected' },
  unknown: { hod: 'waiting', hr: 'waiting', security: 'waiting' },
};

/** A rejected pass's route by the step that refused it: the steps before it are done, the one after it never came. */
const REJECTED_AT: Partial<Record<string, Record<RouteKey, RouteState>>> = {
  hr: { hod: 'done', hr: 'rejected', security: 'waiting' },
  security: { hod: 'done', hr: 'done', security: 'rejected' },
};

type RouteSource = Pick<ExitPass, 'steps' | 'stage'> & Partial<Pick<ExitPass, 'rejected_at_step'>>;

function fallbackStates(pass: RouteSource): Record<RouteKey, RouteState> {
  if (pass.stage === 'rejected' && pass.rejected_at_step) return REJECTED_AT[pass.rejected_at_step] ?? STATES_BY_STAGE.rejected;
  return STATES_BY_STAGE[pass.stage];
}

function stepsOf(pass: RouteSource): Map<RouteKey, PassStep> {
  const byKey = new Map<RouteKey, PassStep>();
  for (const step of pass.steps) {
    if ((ROUTE_KEYS as readonly string[]).includes(step.key)) byKey.set(step.key as RouteKey, step);
  }
  const fallback = fallbackStates(pass);
  for (const key of ROUTE_KEYS) {
    if (!byKey.has(key)) byKey.set(key, { key, state: fallback[key], by: null });
  }
  return byKey;
}

/**
 * The three steps of the route for the workflow kit's `ApprovalRoute`, in order: head of department, Human Resources, Security at
 * the jetty. The refused step carries the reason, so it is seen where it happened.
 */
export function passRoute(pass: RouteSource & Pick<ExitPass, 'reject_reason'>): Step[] {
  const byKey = stepsOf(pass);
  return ROUTE_KEYS.map((key) => {
    const step = byKey.get(key) as PassStep;
    const reason = step.state === 'rejected' ? pass.reject_reason?.trim() : '';
    return {
      key,
      label: ROUTE_LABELS[key],
      state: step.state,
      by: step.by,
      remarks: reason ? reason : null,
    };
  });
}

/** Who refused it, in words, for the line above the reason. */
export function rejectedTitle(pass: Pick<ExitPass, 'stage' | 'rejected_at_step'>): string {
  if (pass.stage === 'gate_rejected' || pass.rejected_at_step === 'security') return 'Security stopped this at the gate';
  switch (pass.rejected_at_step) {
    case 'hod':
      return 'The head of department rejected this pass';
    case 'hr':
      return 'Human Resources rejected this pass';
    case 'system':
      return 'This pass was not approved in time';
    default:
      return 'This pass was rejected';
  }
}

/** The pass shows its QR code while it is approved and has not been used at the jetty yet. */
export function showsQr(pass: Pick<ExitPass, 'stage' | 'qr_value'>): boolean {
  return pass.stage === 'approved' && pass.qr_value !== '';
}
