/**
 * The types of the exit pass module (wave B plan 3.1). The field names are the API's own (snake_case), so a pass read from the
 * server, a pass written to the cache and a body sent to the server all use one spelling.
 */
import type { Person } from '@/features/workflow';

/**
 * Where a pass is in its life, from the server's stage rule (`ExitPassStatus::stage()`). `unknown` is an old row nobody can act
 * on, and also what the app calls a stage a newer server has added.
 */
export const PASS_STAGES = ['hod_pending', 'hr_pending', 'approved', 'cleared', 'returned', 'rejected', 'gate_rejected', 'unknown'] as const;
export type PassStage = (typeof PASS_STAGES)[number];

/** The three steps of the route, in order. */
export const ROUTE_KEYS = ['hod', 'hr', 'security'] as const;
export type RouteKey = (typeof ROUTE_KEYS)[number];

/** What a step of the route is: finished, waiting for someone now, not reached yet, or where the pass was refused. */
export type RouteState = 'done' | 'now' | 'waiting' | 'rejected';

export interface PassStep {
  key: string;
  state: RouteState;
  /** Who approved or refused it, as a name; null when nobody did (or the gate wrote no name). */
  by: string | null;
}

/** What the signed-in person may do with this pass. The server works it out; the app only hides the buttons it would refuse. */
export type PassCan = {
  edit: boolean;
  delete: boolean;
  approve: boolean;
  reject: boolean;
  security_approve: boolean;
  security_reject: boolean;
};

export interface ExitPass {
  id: number;
  /** "EPID/123". */
  number: string;
  person: Person;
  /** The name of whoever made the pass (an HOD or Admin when it was made for somebody else). */
  created_by_name: string | null;
  /** "YYYY-MM-DD". */
  departure_date: string;
  return_date: string;
  destination: string;
  /** `Boat` or `Seaplane/Domestic`. */
  transfer_mode: string;
  /** One of the six leave values: `Annual Leave`, `Off Day`, `R&R`, `Emergency`, `Business Leave`, `Other Leave`. */
  leave_type: string;
  stage: PassStage;
  steps: PassStep[];
  reject_reason: string | null;
  /** `hod`, `hr`, `system` or `security`. */
  rejected_at_step: string | null;
  /** What the QR code holds: the pass id as text, the same text the website's code holds. */
  qr_value: string;
  can: PassCan;
  created_at: string | null;
  updated_at: string | null;
}

/** One choice of the form: the value goes to the server, the label is what the person reads. */
export interface Choice {
  value: string;
  label: string;
}

/** `GET /exit-passes/form`. */
export interface PassForm {
  leave_types: Choice[];
  transfer_modes: Choice[];
  /** The person's own pass that still waits for the HOD: the form opens it for editing instead of making a second one. */
  open_pass: ExitPass | null;
  can_create_for_others: boolean;
  /** The resort's calendar day, "YYYY-MM-DD": the earliest departure the server accepts. */
  today: string;
}

/** The five fields every write carries. */
export interface PassFields {
  departure_date: string;
  return_date: string;
  destination: string;
  transfer_mode: string;
  leave_type: string;
}

/** The body of a create: the five fields, and the person it is for when it is not the signed-in one. */
export interface CreateBody extends PassFields {
  for_staff_id?: string;
}

/** The body of an on-behalf create. */
export interface OnBehalfBody extends PassFields {
  staff_ids: string[];
}

export interface OnBehalfSkip {
  staff_id: string;
  /** `not_allowed`, `duplicate`, `open_pass_exists`, `failed`; a newer server may send another word. */
  reason: string;
}

export interface OnBehalfResult {
  created: ExitPass[];
  skipped: OnBehalfSkip[];
}

/** What the lists can be narrowed by (the website's history page and the "All passes" screen). */
export interface PassFilters {
  scope: 'mine' | 'all';
  /** Part of a name, a staff ID, a destination, a leave type or a pass number. */
  q?: string;
  stage?: PassStage;
  leave_type?: string;
  /** "YYYY-MM-DD", inclusive, on the departure date. */
  from?: string;
  to?: string;
}
