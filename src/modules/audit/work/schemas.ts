/**
 * Corrective actions, issues and investigations (task C-APP-AUD-03): what the gateway answers for them, checked with zod before a screen
 * sees it, and the three forms the screens send.
 *
 * The gateway is a pass-through (wave-C.md section 2.4, portal docs/coraflow-native/api-v1/audit.md), so the rules of the core's
 * `../schemas` hold here too: the website's own snake_case keys, numbers as numbers or as text, dates as text, and every schema lenient
 * about keys the app does not read. A row without its id is dropped instead of failing the list.
 *
 * An action of a list (`ActionSummary`) and an issue of a list (`IssueSummary`) are the core's. This file adds what the detail answers
 * carry (comments, photos, evidence), the investigation row, and the forms.
 *
 * The statuses are the website's and nothing else is invented: an action is `open`, `in_progress`, `on_hold` or `completed`; an issue is
 * `open`, `in_progress` or `resolved` (its column takes any word, so a word the app does not know is kept as text); an investigation is
 * `open`, `in_progress`, `review` or `closed`.
 */
import { z } from 'zod';

import { PRIORITIES, parseActionSummary, parseIssueSummary, toId, type ActionStatus, type ActionSummary, type IssueSummary, type Priority } from '../schemas';

// ---------------------------------------------------------------------------------------------------------
// Loose readers (the same as the core's, which are not exported)
// ---------------------------------------------------------------------------------------------------------

const id = z.unknown().optional().transform(toId);
const text = z.unknown().optional().transform((value) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)));
const maybeText = z.unknown().optional().transform((value) => (typeof value === 'string' && value !== '' ? value : null));

/** A text of a known set, or the fallback for any other value. */
function oneOf<const T extends readonly string[]>(allowed: T, fallback: T[number]) {
  return z.unknown().optional().transform((value): T[number] => (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value : fallback));
}

/** The rows of a list that read as `schema`, in order; a row without an id is not a row. */
function listOf<S extends z.ZodType<{ id: number | null }>>(raw: unknown, schema: S): z.output<S>[] {
  if (!Array.isArray(raw)) return [];
  const rows: z.output<S>[] = [];
  for (const item of raw) {
    const parsed = schema.safeParse(item);
    if (parsed.success && parsed.data.id !== null) rows.push(parsed.data);
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------
// Vocabulary (the website's select boxes and ENUM columns)
// ---------------------------------------------------------------------------------------------------------

/** The three statuses of an issue, in the order of the website's filter tabs. */
export const ISSUE_STATUSES = ['open', 'in_progress', 'resolved'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** The categories of the website's Report issue form. */
export const ISSUE_CATEGORIES = ['safety', 'maintenance', 'housekeeping', 'fnb', 'guest_complaint', 'other'] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

/** The ENUM column `ca_investigations.status`. */
export const INVESTIGATION_STATUSES = ['open', 'in_progress', 'review', 'closed'] as const;
export type InvestigationStatus = (typeof INVESTIGATION_STATUSES)[number];

/** `ca_investigations.severity`: the values of a priority, in the website's own order for a severity (Low, Medium, High, Critical). */
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** The Root cause category select of the website's investigation form: the value it stores and the words it shows. */
export const ROOT_CAUSE_CATEGORIES = [
  { value: 'Human Error', label: 'Human error' },
  { value: 'Equipment', label: 'Equipment failure' },
  { value: 'Process', label: 'Process gap' },
  { value: 'Environment', label: 'Environmental' },
  { value: 'Training', label: 'Training deficiency' },
  { value: 'Communication', label: 'Communication' },
] as const;
const ROOT_CAUSE_VALUES = ROOT_CAUSE_CATEGORIES.map((category) => category.value);
export type RootCauseCategory = (typeof ROOT_CAUSE_VALUES)[number];

// ---------------------------------------------------------------------------------------------------------
// Comments and photos
// ---------------------------------------------------------------------------------------------------------

const commentSchema = z.looseObject({
  id,
  user_id: id,
  comment: text,
  created_at: maybeText,
  user_name: maybeText,
});

/** A comment on an action (`ca_action_comments`) or on an issue (`ca_issue_comments`), with who wrote it. */
export type WorkComment = z.output<typeof commentSchema> & { id: number };

/** `comments[]` of get_action and get_issue (oldest first), without the rows that are not rows. */
export function parseWorkComments(raw: unknown): WorkComment[] {
  return listOf(raw, commentSchema) as WorkComment[];
}

const photoSchema = z.looseObject({
  id,
  file_path: text,
  caption: maybeText,
  created_at: maybeText,
  /** "inspection" for the photos of the question an action came from (get_action adds them after the action's own); null otherwise. */
  source: maybeText,
  question_id: id,
});

/** A photo of an action or of an issue: `file_path` is already a full address. */
export type WorkPhoto = z.output<typeof photoSchema> & { id: number };

/** `photos[]` of get_action and get_issue, in the website's order, without the rows that are not rows. */
export function parseWorkPhotos(raw: unknown): WorkPhoto[] {
  return listOf(raw, photoSchema) as WorkPhoto[];
}

// ---------------------------------------------------------------------------------------------------------
// Action and issue details
// ---------------------------------------------------------------------------------------------------------

/** `data.action` of get_action: the action with its comments and photos. */
export interface ActionDetail extends ActionSummary {
  comments: WorkComment[];
  photos: WorkPhoto[];
}

/** `data.action` of get_action, or null when it is not an action (no id). */
export function parseActionDetail(raw: unknown): ActionDetail | null {
  const action = parseActionSummary(raw);
  if (action === null) return null;
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return { ...action, comments: parseWorkComments(source.comments), photos: parseWorkPhotos(source.photos) };
}

/** `data.issue` of get_issue: the issue with its comments and photos. The website's detail answer carries no `location_name`. */
export interface IssueDetail extends IssueSummary {
  comments: WorkComment[];
  photos: WorkPhoto[];
}

/** `data.issue` of get_issue, or null when it is not an issue (no id). */
export function parseIssueDetail(raw: unknown): IssueDetail | null {
  const issue = parseIssueSummary(raw);
  if (issue === null) return null;
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return { ...issue, comments: parseWorkComments(source.comments), photos: parseWorkPhotos(source.photos) };
}

// ---------------------------------------------------------------------------------------------------------
// Investigations
// ---------------------------------------------------------------------------------------------------------

const evidenceSchema = z.looseObject({
  id,
  investigation_id: id,
  file_path: text,
  description: maybeText,
  uploaded_by: id,
  created_at: maybeText,
  uploader_name: maybeText,
});

/** A piece of evidence of an investigation (`ca_investigation_evidence`) with who uploaded it. */
export type WorkEvidence = z.output<typeof evidenceSchema> & { id: number };

const investigationSchema = z.looseObject({
  id,
  /** The website's column is NOT NULL, but nothing on the server refuses a blank: the reader below does. */
  title: text,
  issue_id: id,
  description: maybeText,
  severity: oneOf(SEVERITIES, 'medium'),
  status: oneOf(INVESTIGATION_STATUSES, 'open'),
  lead_user_id: id,
  root_cause_category: maybeText,
  root_cause_description: maybeText,
  /** Decoded by the website in the detail answer. The website's empty JSON object arrives as an empty list, which is the same as nothing. */
  corrective_actions_json: z.unknown().optional().transform((value) => (Array.isArray(value) && value.length === 0 ? null : value)),
  resolution: maybeText,
  created_by: id,
  created_at: maybeText,
  updated_at: maybeText,
  lead_name: maybeText,
  creator_name: maybeText,
  issue_title: maybeText,
  evidence: z.unknown().optional().transform((value) => listOf(value, evidenceSchema)),
});

/**
 * An investigation of a list (`lead_name`, `issue_title`) or of the detail answer (also `creator_name` and `evidence`). A row without
 * an id or without a title is not an investigation.
 */
export type Investigation = z.output<typeof investigationSchema> & { id: number; title: string };

/** `data.investigation` of get_investigation, or null when it is not an investigation (no id, or no title). */
export function parseInvestigation(raw: unknown): Investigation | null {
  const parsed = investigationSchema.safeParse(raw);
  if (!parsed.success || parsed.data.id === null || parsed.data.title.trim() === '') return null;
  return parsed.data as Investigation;
}

/** `data.investigations` of get_investigations; a row that is not one is dropped. */
export function parseInvestigations(raw: unknown): Investigation[] {
  if (!Array.isArray(raw)) return [];
  const rows: Investigation[] = [];
  for (const item of raw) {
    const row = parseInvestigation(item);
    if (row !== null) rows.push(row);
  }
  return rows;
}

/**
 * The `details_json` of an activity row: an object when it is one, also when it arrived as the JSON text MySQL gives (the gateway
 * decodes some JSON columns and not others), and null for nothing, a list, or text that is not JSON.
 */
export function detailsOf(value: unknown): Record<string, unknown> | null {
  let candidate = value;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  return typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate) ? (candidate as Record<string, unknown>) : null;
}

// ---------------------------------------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------------------------------------

/** `ca_actions.title`, `ca_issues.title` and `ca_investigations.title` are VARCHAR(500). */
export const TITLE_MAX = 500;
/** The longest comment the app sends; the column is TEXT, this keeps one comment readable. */
export const COMMENT_MAX = 2000;

export const MESSAGE_TITLE_REQUIRED = 'Enter a title.';
export const MESSAGE_TITLE_TOO_LONG = `A title can have at most ${TITLE_MAX} characters.`;

/** A person by `users.id`, or null for none. */
const personId = z.number().int().positive().nullable();
/** A whole id, or null for none. */
const recordId = z.number().int().positive().nullable();
/** A day as the date field gives it: "YYYY-MM-DD", or "" for none. */
const day = z.string().trim();
const title = z.string().trim().min(1, MESSAGE_TITLE_REQUIRED).max(TITLE_MAX, MESSAGE_TITLE_TOO_LONG);

/** The form of a corrective action: the website's fields, without its status box (the status is changed from the action itself). */
export const actionFormSchema = z.object({
  title,
  description: z.string().trim(),
  priority: z.enum(PRIORITIES),
  due_date: day,
  assigned_to: personId,
});
export type ActionFormValues = z.infer<typeof actionFormSchema>;

/** What the form must know about the action it edits, to leave alone what it does not edit. */
export interface ActionEditTarget {
  id: number;
  status: ActionStatus;
  inspection_id: number | null;
  answer_id: number | null;
}

/**
 * The body of `save_action` for a new action (`current` left out) or for an edit.
 *
 * An edit sends the action's status, inspection and question unchanged, which the website's own form does not do: the dispatcher fills an
 * absent `inspection_id` and `answer_id` with null (the website's edit form detaches an action from its inspection that way), and it
 * maps an absent `status` to "open" on the linked portal task, which would set a task back to Pending while the action stays as it is.
 * A new action is open, the website's default. No assignee and no due date are empty texts, the way the website clears them.
 */
export function actionPayload(values: ActionFormValues, current?: ActionEditTarget): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    title: values.title,
    description: values.description,
    priority: values.priority,
    due_date: values.due_date,
    assigned_to: values.assigned_to ?? '',
    status: current?.status ?? 'open',
  };
  if (current) {
    payload.id = current.id;
    payload.inspection_id = current.inspection_id ?? '';
    payload.answer_id = current.answer_id ?? '';
  }
  return payload;
}

/** The form of an issue: the fields of the website's Report issue form. The priority is the website's name for it (`priority`). */
export const issueFormSchema = z.object({
  title,
  description: z.string().trim(),
  category: z.enum(ISSUE_CATEGORIES),
  priority: z.enum(PRIORITIES),
  location_id: recordId,
  assigned_to: personId,
  due_date: day,
});
export type IssueFormValues = z.infer<typeof issueFormSchema>;

export interface IssueSaveTarget {
  /** The issue being edited; left out for a new one. */
  id?: number;
  /** The photos uploaded for this issue that are not linked to it yet: the `photo_id` of each upload. */
  photoIds?: readonly number[];
}

/**
 * The body of `save_issue`. The status is never sent: the website's form leaves it, a new issue is open, and the status changes from the
 * issue itself. `photo_ids` links the photos that were uploaded before the issue was saved (the server links only photos that have no
 * issue yet). An edit sends no field it does not show, so the reported-by and the status stay.
 */
export function issuePayload(values: IssueFormValues, target: IssueSaveTarget = {}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    title: values.title,
    description: values.description,
    category: values.category,
    priority: values.priority,
    location_id: values.location_id ?? '',
    assigned_to: values.assigned_to ?? '',
    due_date: values.due_date,
  };
  if (target.id !== undefined) payload.id = target.id;
  const photoIds = target.photoIds ?? [];
  if (photoIds.length > 0) payload.photo_ids = [...photoIds];
  return payload;
}

/**
 * The body of `save_issue` for a status step (Start progress, Reopen): the id, the next status, and the three fields the server would
 * otherwise empty.
 *
 * The website's button sends only the id and the status (`updateIssueStatus` in issues.js), but the dispatcher always writes
 * `location_id`, `assigned_to` and `due_date`, which it fills with null when the body leaves them out (`AuditController::saveIssue`): a
 * body of only the id and the status empties the place, the assignee and the due day. So the step sends those three as the phone last saw
 * them, and nothing else: the other fields are written only when the body holds them, so leaving them out keeps whatever is on the server,
 * also an edit someone made on the website after the phone last read the issue. A key whose value is null is left out: the server then
 * writes null, which is what the issue holds.
 */
export function issueStatusPayload(issue: IssueDetail, status: Exclude<IssueStatus, 'resolved'>): Record<string, unknown> {
  return withoutNull({ id: issue.id, status, location_id: issue.location_id, assigned_to: issue.assigned_to, due_date: issue.due_date });
}

/** The form of an investigation: the fields of the website's New investigation form. */
export const investigationFormSchema = z.object({
  title,
  severity: z.enum(SEVERITIES),
  issue_id: recordId,
  lead_user_id: personId,
  description: z.string().trim(),
  root_cause_category: z.enum(ROOT_CAUSE_VALUES).nullable(),
  root_cause_description: z.string().trim(),
  resolution: z.string().trim(),
});
export type InvestigationFormValues = z.infer<typeof investigationFormSchema>;

/** The body of `save_investigation`: the website's fields, with null for no linked issue, no lead and no root cause category. */
export function investigationPayload(values: InvestigationFormValues): Record<string, unknown> {
  return {
    title: values.title,
    severity: values.severity,
    issue_id: values.issue_id,
    lead_user_id: values.lead_user_id,
    description: values.description,
    root_cause_category: values.root_cause_category,
    root_cause_description: values.root_cause_description,
    resolution: values.resolution,
  };
}

/**
 * The body of `save_investigation` for a step (Start, Submit review, Close): the id, the next status, and the two fields the server would
 * otherwise empty.
 *
 * The website's button sends only the id and the status (`updateInvStatus` in investigations.blade.php), but the dispatcher always
 * writes `issue_id` and `lead_user_id`, with null when the body leaves them out (`AuditController::saveInvestigation`): that body empties
 * the lead and the linked issue. So the step sends those two as the phone last saw them, and nothing else: the title, the severity, the
 * texts and the corrective actions are written only when the body holds them, so leaving them out keeps whatever is on the server, also
 * a root cause someone saved on the website after the phone last read the investigation. A key whose value is null is left out: the
 * server then writes null, which is what the row holds.
 */
export function investigationStepPayload(row: Investigation, status: InvestigationStatus): Record<string, unknown> {
  return withoutNull({ id: row.id, status, issue_id: row.issue_id, lead_user_id: row.lead_user_id });
}

/** The body without the keys whose value is null: for a dispatcher that fills those with null by itself. */
function withoutNull(body: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));
}

export type { ActionStatus, Priority };
