/**
 * The words of corrective actions, issues and investigations (task C-APP-AUD-03): pure functions, no React. What is late, which rows a
 * filter keeps, the icon and the word of every status, the statuses the website offers from each one, where an action came from and
 * the lines of its history.
 *
 * The website's own rules are copied, not invented: an action is overdue when its due day is before today and it is not completed
 * (actions.blade.php, `isOverdue`); the statuses offered from each one are the buttons of the website's detail panels; the words are
 * the website's labels (`statusLabels`, `categoryLabels`, `sevMap`).
 */
import type { IconName, PillTone } from '@/ui';

import { auditDateTime, auditDay, isAuditPast, type LegacyZone } from '../dates';
import { parseActivityRows, type ActionStatus, type ActivityRow, type Inspection, type Priority } from '../schemas';

import { detailsOf, type InvestigationStatus, type IssueStatus, type Severity } from './schemas';

// ---------------------------------------------------------------------------------------------------------
// Pills: every status is an icon and a word
// ---------------------------------------------------------------------------------------------------------

/** What a status pill needs from the kit (`Pill`): a colour family, an icon and the word. */
export interface PillSpec {
  tone: PillTone;
  icon: IconName;
  label: string;
}

const ACTION_STATUS: Record<ActionStatus, PillSpec> = {
  open: { tone: 'coral', icon: 'circle-dash', label: 'Open' },
  in_progress: { tone: 'sky', icon: 'clock', label: 'In progress' },
  on_hold: { tone: 'lagoon', icon: 'slash', label: 'On hold' },
  completed: { tone: 'teal', icon: 'check-circle', label: 'Completed' },
};

/**
 * A priority, as the website's four colours in the kit's tones. Critical is "needs a look" (coral), never the danger of an error: the
 * mockup keeps danger for errors and destructive actions alone (REVIEW.md, "Keep").
 */
const PRIORITY: Record<Priority, PillSpec> = {
  critical: { tone: 'coral', icon: 'alert', label: 'Critical' },
  high: { tone: 'coral', icon: 'arrow-r', label: 'High' },
  medium: { tone: 'sky', icon: 'minus', label: 'Medium' },
  low: { tone: 'grey', icon: 'info', label: 'Low' },
};

/** The website's three statuses. Typed by word, because `issueStatusPill` asks with any word the column may hold. */
const ISSUE_STATUS: Record<string, PillSpec> = {
  open: ACTION_STATUS.open,
  in_progress: ACTION_STATUS.in_progress,
  resolved: { tone: 'teal', icon: 'check-circle', label: 'Resolved' },
};

/** The website's `categoryLabels` and `categoryColors`, in the kit's tones (Safety is "needs a look": coral, like the website's red). */
const ISSUE_CATEGORY: Record<string, PillSpec> = {
  safety: { tone: 'coral', icon: 'shield', label: 'Safety' },
  maintenance: { tone: 'coral', icon: 'gear', label: 'Maintenance' },
  housekeeping: { tone: 'sky', icon: 'hk', label: 'Housekeeping' },
  fnb: { tone: 'lagoon', icon: 'bottle', label: 'F&B' },
  guest_complaint: { tone: 'sky', icon: 'comment', label: 'Guest complaint' },
  other: { tone: 'grey', icon: 'info', label: 'Other' },
};

const INVESTIGATION_STATUS: Record<InvestigationStatus, PillSpec> = {
  open: ACTION_STATUS.open,
  in_progress: ACTION_STATUS.in_progress,
  review: { tone: 'lagoon', icon: 'eye', label: 'Under review' },
  closed: { tone: 'teal', icon: 'check-circle', label: 'Closed' },
};

/** The mark of an action whose due day is over: it needs a look, so coral and not the danger of an error. */
export const OVERDUE_PILL: PillSpec = { tone: 'coral', icon: 'clock', label: 'Overdue' };

/** "_and-this" becomes "And this"; anything else becomes "Other". */
function humanize(value: string, empty: string): string {
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words === '' ? empty : words.charAt(0).toUpperCase() + words.slice(1);
}

/** Takes any word, so a row that drifted from the four can still be named: an unknown one reads as the plainest status. */
export function actionStatusPill(status: ActionStatus | string): PillSpec {
  return ACTION_STATUS[status as ActionStatus] ?? ACTION_STATUS.open;
}

export function priorityPill(priority: Priority): PillSpec {
  return PRIORITY[priority] ?? PRIORITY.medium;
}

/** A severity has the values of a priority, so it has its words too. */
export function severityPill(severity: Severity): PillSpec {
  return PRIORITY[severity] ?? PRIORITY.medium;
}

/** The status of an issue. The column takes any word: one the app has no pill for is written out in grey, never hidden. */
export function issueStatusPill(status: string): PillSpec {
  const known = Object.prototype.hasOwnProperty.call(ISSUE_STATUS, status) ? ISSUE_STATUS[status] : undefined;
  if (known) return known;
  return { tone: 'grey', icon: 'info', label: humanize(status, 'No status') };
}

export function issueCategoryPill(category: string | null | undefined): PillSpec {
  const key = typeof category === 'string' ? category : '';
  const known = Object.prototype.hasOwnProperty.call(ISSUE_CATEGORY, key) ? ISSUE_CATEGORY[key] : undefined;
  if (known) return known;
  return { tone: 'grey', icon: 'info', label: humanize(key, 'Other') };
}

/** Takes any word too: an unknown one reads as the plainest status. */
export function investigationStatusPill(status: InvestigationStatus | string): PillSpec {
  return INVESTIGATION_STATUS[status as InvestigationStatus] ?? INVESTIGATION_STATUS.open;
}

// ---------------------------------------------------------------------------------------------------------
// Late
// ---------------------------------------------------------------------------------------------------------

const NOT_DONE: ReadonlySet<string> = new Set(['completed', 'resolved']);

/**
 * True when the due day is over in Maldives and the work is not finished. The website marks an action overdue when `due_date` is before
 * today and its status is not "completed"; an issue is late the same way until it is resolved. A missing or unreadable date is never late.
 */
function isLate(row: { due_date: string | null; status: string }, zone: LegacyZone | undefined, now: number): boolean {
  if (row.due_date === null || row.due_date === '' || NOT_DONE.has(row.status)) return false;
  return isAuditPast(row.due_date, zone, now);
}

export function actionIsOverdue(action: { due_date: string | null; status: string }, zone?: LegacyZone, now: number = Date.now()): boolean {
  return isLate(action, zone, now);
}

export function isIssueOverdue(issue: { due_date: string | null; status: string }, zone?: LegacyZone, now: number = Date.now()): boolean {
  return isLate(issue, zone, now);
}

// ---------------------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------------------

/** One choice of a filter row: the value sent or matched, the words on the chip, and the icon of the status it stands for. */
export interface FilterOption<V extends string = string> {
  value: V;
  label: string;
  icon?: IconName;
}

export type ActionStatusFilter = 'all' | ActionStatus | 'overdue';
export type ActionPriorityFilter = 'all' | Priority;

/** The website's status tabs, in its order (Overdue is one of them). */
export const ACTION_STATUS_FILTERS: readonly FilterOption<ActionStatusFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open', icon: 'circle-dash' },
  { value: 'in_progress', label: 'In progress', icon: 'clock' },
  { value: 'on_hold', label: 'On hold', icon: 'slash' },
  { value: 'overdue', label: 'Overdue', icon: 'clock' },
  { value: 'completed', label: 'Completed', icon: 'check-circle' },
];

export const ACTION_PRIORITY_FILTERS: readonly FilterOption<ActionPriorityFilter>[] = [
  { value: 'all', label: 'Any priority' },
  { value: 'critical', label: 'Critical', icon: 'alert' },
  { value: 'high', label: 'High', icon: 'arrow-r' },
  { value: 'medium', label: 'Medium', icon: 'minus' },
  { value: 'low', label: 'Low', icon: 'info' },
];

export type IssueStatusFilter = 'all' | IssueStatus;
export type IssueCategoryFilter = 'all' | string;

export const ISSUE_STATUS_FILTERS: readonly FilterOption<IssueStatusFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open', icon: 'circle-dash' },
  { value: 'in_progress', label: 'In progress', icon: 'clock' },
  { value: 'resolved', label: 'Resolved', icon: 'check-circle' },
];

export const ISSUE_CATEGORY_FILTERS: readonly FilterOption<IssueCategoryFilter>[] = [
  { value: 'all', label: 'All categories' },
  { value: 'safety', label: 'Safety', icon: 'shield' },
  { value: 'maintenance', label: 'Maintenance', icon: 'gear' },
  { value: 'housekeeping', label: 'Housekeeping', icon: 'hk' },
  { value: 'fnb', label: 'F&B', icon: 'bottle' },
  { value: 'guest_complaint', label: 'Guest complaint', icon: 'comment' },
  { value: 'other', label: 'Other', icon: 'info' },
];

export type InvestigationStatusFilter = 'all' | InvestigationStatus;

export const INVESTIGATION_STATUS_FILTERS: readonly FilterOption<InvestigationStatusFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open', icon: 'circle-dash' },
  { value: 'in_progress', label: 'In progress', icon: 'clock' },
  { value: 'review', label: 'Under review', icon: 'eye' },
  { value: 'closed', label: 'Closed', icon: 'check-circle' },
];

export interface ActionFilters {
  /** A real status goes to the server (`get_actions` takes `status`); "overdue" is the phone's, as it is the website's. */
  status: ActionStatusFilter;
  priority: ActionPriorityFilter;
}

export const ALL_ACTIONS: ActionFilters = { status: 'all', priority: 'all' };

/** The rows that pass the phone's own checks: the status when a real one is chosen, the priority, and "overdue" when it is chosen. */
export function filterActions<T extends { priority: Priority; status: string; due_date: string | null }>(
  rows: readonly T[],
  filters: ActionFilters,
  zone?: LegacyZone,
  now: number = Date.now(),
): T[] {
  const wanted = filters.status === 'all' || filters.status === 'overdue' ? null : filters.status;
  return rows.filter(
    (row) =>
      (wanted === null || row.status === wanted) && (filters.priority === 'all' || row.priority === filters.priority) && (filters.status !== 'overdue' || isLate(row, zone, now)),
  );
}

/** The website filters investigations by nothing, so the status filter is the phone's. The server's order is kept. */
export function filterInvestigations<T extends { status: InvestigationStatus }>(rows: readonly T[], status: InvestigationStatusFilter): T[] {
  return status === 'all' ? [...rows] : rows.filter((row) => row.status === status);
}

/** How many investigations are in each status, and in all, for the filter chips. */
export function investigationCounts(rows: readonly { status: InvestigationStatus }[]): Record<InvestigationStatusFilter, number> {
  const counts: Record<InvestigationStatusFilter, number> = { all: rows.length, open: 0, in_progress: 0, review: 0, closed: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

// ---------------------------------------------------------------------------------------------------------
// The statuses the website offers from each one
// ---------------------------------------------------------------------------------------------------------

export type WorkKind = 'action' | 'issue' | 'investigation';

const TARGETS: Record<WorkKind, Record<string, readonly string[]>> = {
  // actions.blade.php: Start Progress from Open; Hold from In Progress; Resume from On Hold; Mark Done from the three; Reopen from Completed.
  action: { open: ['in_progress', 'completed'], in_progress: ['on_hold', 'completed'], on_hold: ['in_progress', 'completed'], completed: ['open'] },
  // issues.js: Start Progress from Open; Resolve until it is resolved; Reopen from Resolved.
  issue: { open: ['in_progress', 'resolved'], in_progress: ['resolved'], resolved: ['open'] },
  // investigations.blade.php: Start, then Submit review, then Close.
  investigation: { open: ['in_progress'], in_progress: ['review'], review: ['closed'], closed: [] },
};

/** The statuses the website's detail offers from `status`: the only ones the app offers, in the website's order. */
export function statusTargets(kind: WorkKind, status: string): readonly string[] {
  return Object.prototype.hasOwnProperty.call(TARGETS[kind], status) ? TARGETS[kind][status] : [];
}

const VERBS: Record<WorkKind, Record<string, string>> = {
  action: { 'open>in_progress': 'Start progress', 'in_progress>on_hold': 'Hold', 'on_hold>in_progress': 'Resume', 'completed>open': 'Reopen', completed: 'Mark done' },
  issue: { 'open>in_progress': 'Start progress', 'resolved>open': 'Reopen', resolved: 'Resolve' },
  investigation: {},
};

/** The website's own words for a status change, for a screen reader's hint and a toast: "Start progress", "Mark done", "Reopen". */
export function statusVerb(kind: WorkKind, from: string, to: string): string {
  const verbs = VERBS[kind];
  const step = `${from}>${to}`;
  if (Object.prototype.hasOwnProperty.call(verbs, step)) return verbs[step];
  if (Object.prototype.hasOwnProperty.call(verbs, to)) return verbs[to];
  return 'Change status';
}

/** The one step button of an investigation, with the website's words ("Start", "Submit review", "Close"); null once it is closed. */
const INVESTIGATION_STEPS: Partial<Record<InvestigationStatus, string>> = { open: 'Start', in_progress: 'Submit review', review: 'Close' };

export function investigationStep(status: InvestigationStatus): string | null {
  return INVESTIGATION_STEPS[status] ?? null;
}

// ---------------------------------------------------------------------------------------------------------
// Words of a row
// ---------------------------------------------------------------------------------------------------------

export const UNASSIGNED = 'Unassigned';
export const NO_DUE_DATE = 'No due date';

export function assigneeText(name: string | null | undefined): string {
  return typeof name === 'string' && name.trim() !== '' ? name : UNASSIGNED;
}

/** "Due Sun 22 Nov", or that there is no due date. */
export function dueText(dueDate: string | null | undefined, zone?: LegacyZone): string {
  const day = auditDay(dueDate, zone);
  return day === '' ? NO_DUE_DATE : `Due ${day}`;
}

/**
 * The name of an issue's location. `get_issue` joins no location (only the list does), so the location is looked up by its id in the
 * website's locations; the name the list row carried is the fallback; null when neither knows it.
 */
export function issueLocationName(
  issue: { location_id: number | null; location_name: string | null },
  locations: readonly { id: number; name: string }[],
): string | null {
  if (issue.location_id !== null) {
    const location = locations.find((candidate) => candidate.id === issue.location_id);
    if (location) return location.name;
  }
  return issue.location_name;
}

// ---------------------------------------------------------------------------------------------------------
// Where an action came from
// ---------------------------------------------------------------------------------------------------------

/** The question an action was raised from, as the inspection answers it. `answer_id` of an action is a question id (audit.md note 4). */
export interface ActionSource {
  sectionName: string;
  questionLabel: string;
  /** The answer as text ("No"), or null when the question was left unanswered. */
  answerValue: string | null;
  notes: string | null;
  flagged: boolean;
}

export function findSource(inspection: Inspection, questionId: number | null): ActionSource | null {
  if (questionId === null) return null;
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      if (question.id !== questionId) continue;
      return { sectionName: section.name, questionLabel: question.label, answerValue: question.answer_value, notes: question.answer_notes, flagged: question.is_flagged };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// History: the activity log's rows about one record
// ---------------------------------------------------------------------------------------------------------

/** A row of the activity log as the history reads it: the core's row, with what its `details` column says. */
export type HistorySource = Pick<ActivityRow, 'id' | 'user_name' | 'action' | 'resource_type' | 'resource_id' | 'created_at'> & {
  /** The `details_json` column: an object, or the JSON text MySQL gives, or nothing. */
  details_json?: unknown;
};

/** `data.logs` of get_activity_log as history rows: a row without an id is dropped. */
export function historyRowsOf(raw: unknown): HistorySource[] {
  if (!Array.isArray(raw)) return [];
  const rows: HistorySource[] = [];
  for (const item of raw) {
    const [row] = parseActivityRows([item]);
    if (!row) continue;
    const details = typeof item === 'object' && item !== null ? (item as Record<string, unknown>).details_json : undefined;
    rows.push({ ...row, details_json: detailsOf(details) });
  }
  return rows;
}

export interface HistoryLine {
  id: number;
  /** What was done: "Saved the action", "Status changed to Completed". */
  text: string;
  /** Who did it; "Someone" when the row does not say. */
  who: string;
  /** "Sat 21 Nov, 09:00"; "" when the row has no readable time. */
  when: string;
}

const HISTORY_TEXT: Record<WorkKind, Record<string, string>> = {
  action: { action_saved: 'Saved the action', action_status_changed: "Changed the action's status", action_deleted: 'Deleted the action' },
  issue: { issue_saved: 'Saved the issue', issue_resolved: 'Resolved the issue', issue_deleted: 'Deleted the issue' },
  investigation: { investigation_saved: 'Saved the investigation', investigation_deleted: 'Deleted the investigation' },
};

/**
 * The lines of a record's history: the activity rows about that one record (`resource_type` and `resource_id`), newest first, each with
 * what was done, who did it and when. A status change says to which status when the row's details hold it.
 */
export function historyLines(kind: WorkKind, recordId: number, rows: readonly HistorySource[], zone?: LegacyZone): HistoryLine[] {
  const text = HISTORY_TEXT[kind];
  const word: (status: string) => PillSpec = kind === 'action' ? actionStatusPill : kind === 'issue' ? issueStatusPill : investigationStatusPill;
  return rows
    .filter((row) => row.resource_type === kind && row.resource_id === recordId)
    .map((row) => {
      // The details may still be the JSON text of the column when the rows did not come through `historyRowsOf`.
      const details = detailsOf(row.details_json);
      const status = details ? details.status : undefined;
      const said = Object.prototype.hasOwnProperty.call(text, row.action) ? text[row.action] : undefined;
      return {
        id: row.id,
        text: row.action === 'action_status_changed' && typeof status === 'string' && status !== '' ? `Status changed to ${word(status).label}` : (said ?? humanize(row.action, 'Changed it')),
        who: row.user_name ?? 'Someone',
        when: auditDateTime(row.created_at, zone),
      };
    })
    // The log's ids grow with time, so the highest is the newest.
    .sort((a, b) => b.id - a.id);
}
