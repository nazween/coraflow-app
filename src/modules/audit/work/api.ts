/**
 * The reads and writes of corrective actions, issues and investigations (task C-APP-AUD-03), on top of the gateway client of the core
 * (`../api`). Every answer is checked with a schema before a screen sees it.
 *
 * All of them are online only (wave-C.md section 5: "Everything else in the module is online-only"): the screens send them from
 * `requireOnline()` and never through the outbox. Every write carries the Idempotency-Key the API client makes, or the one the screen
 * keeps for a second try after a lost answer.
 *
 *   read  get_actions, get_action, get_issues, get_issue, get_investigations, get_investigation
 *         get_inspection (the inspection an action came from), get_locations (the core's reader), get_activity_log (an action's history)
 *   write save_action, update_action_status, add_action_comment, delete_action
 *         save_issue (a report or an edit, and a status step with the issue's fields: the server empties the ones a body leaves out),
 *         resolve_issue, add_issue_comment, delete_issue
 *         save_investigation (to start or edit one, and a step with the investigation's fields), delete_investigation
 *   file  POST /audit/upload with type action_photo or issue_photo
 */
import { appendFile, type FormFileSource } from '@/lib/files';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { auditRead, auditUpload, auditWrite, type AuditMeta, type AuditUploadResult } from '../api';
import { fetchLocations } from '../core/data';
import { zoneOf } from '../dates';
import { parseActionSummaries, parseInspection, parseIssueSummaries, toId, type ActionStatus, type ActionSummary, type Inspection, type IssueSummary } from '../schemas';

import { filterActions, historyRowsOf, type ActionFilters, type HistorySource, type WorkKind } from './format';
import {
  actionPayload,
  investigationPayload,
  investigationStepPayload,
  issuePayload,
  issueStatusPayload,
  parseActionDetail,
  parseInvestigation,
  parseInvestigations,
  parseIssueDetail,
  type ActionDetail,
  type ActionEditTarget,
  type ActionFormValues,
  type Investigation,
  type InvestigationFormValues,
  type InvestigationStatus,
  type IssueDetail,
  type IssueFormValues,
  type IssueSaveTarget,
  type IssueStatus,
} from './schemas';

export { fetchLocations };

const UNREADABLE = "We couldn't read that answer. Try again.";

function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>)[name] : undefined;
}

function listIn(data: unknown, name: string): unknown {
  const rows = field(data, name);
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return rows;
}

/** The id a write answers (`{id}`), as a whole number. */
function idOf(data: unknown): number {
  const id = toId(field(data, 'id'));
  if (id === null) throw new Error(UNREADABLE);
  return id;
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

export interface IssueFilters {
  /** `all`, or one of the website's statuses (`get_issues` takes `status`). */
  status: 'all' | IssueStatus;
  /** `all`, or one of the website's categories (`get_issues` takes `category`). */
  category: 'all' | string;
}

/**
 * The corrective actions (`get_actions`), newest first, with the filters applied.
 *
 * The server takes only `status`. A real status is sent to it; "overdue" and the priority are the phone's own, exactly as on the
 * website's page (actions.blade.php reads every action and filters them in the browser), and the status is checked again here so the
 * list is right even when more than that status arrived. The website pages nothing, so this is one page and the last.
 */
export async function fetchActions(filters: ActionFilters, signal: AbortSignal): Promise<ApiFetched<ActionSummary[], CursorPageMeta>> {
  const status = filters.status === 'all' || filters.status === 'overdue' ? undefined : filters.status;
  const { data, meta } = await auditRead<unknown>('get_actions', { status }, { signal });
  const rows = filterActions(parseActionSummaries(listIn(data, 'actions')), filters, zoneOf(meta));
  return { data: rows, meta: { ...meta, next_cursor: null, has_more: false } };
}

/** One action with its comments and photos (`get_action`). The server answers 404 when it is gone. */
export async function fetchAction(id: number, signal: AbortSignal): Promise<ApiFetched<ActionDetail, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_action', { id }, { signal });
  const action = parseActionDetail(field(data, 'action'));
  if (action === null) throw new Error(UNREADABLE);
  return { data: action, meta };
}

/** The issues (`get_issues`): critical first, then newest, as the server sorts them. */
export async function fetchIssues(filters: IssueFilters, signal: AbortSignal): Promise<ApiFetched<IssueSummary[], CursorPageMeta>> {
  const { data, meta } = await auditRead<unknown>(
    'get_issues',
    { status: filters.status === 'all' ? undefined : filters.status, category: filters.category === 'all' ? undefined : filters.category },
    { signal },
  );
  return { data: parseIssueSummaries(listIn(data, 'issues')), meta: { ...meta, next_cursor: null, has_more: false } };
}

/** One issue with its comments and photos (`get_issue`). The server answers 404 when it is gone. */
export async function fetchIssue(id: number, signal: AbortSignal): Promise<ApiFetched<IssueDetail, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_issue', { id }, { signal });
  const issue = parseIssueDetail(field(data, 'issue'));
  if (issue === null) throw new Error(UNREADABLE);
  return { data: issue, meta };
}

/** The investigations (`get_investigations`), newest first. The server takes no filter. */
export async function fetchInvestigations(signal: AbortSignal): Promise<ApiFetched<Investigation[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_investigations', undefined, { signal });
  return { data: parseInvestigations(listIn(data, 'investigations')), meta };
}

/** One investigation with its evidence (`get_investigation`). The server answers 404 when it is gone. */
export async function fetchInvestigation(id: number, signal: AbortSignal): Promise<ApiFetched<Investigation, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_investigation', { id }, { signal });
  const investigation = parseInvestigation(field(data, 'investigation'));
  if (investigation === null) throw new Error(UNREADABLE);
  return { data: investigation, meta };
}

/** The inspection an action came from (`get_inspection`, the core's schema and key): its sections and questions say which question raised it. */
export async function fetchInspection(inspectionId: number, signal: AbortSignal): Promise<ApiFetched<Inspection, AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_inspection', { id: inspectionId }, { signal });
  const inspection = parseInspection(field(data, 'inspection'));
  if (inspection === null) throw new Error(UNREADABLE);
  return { data: inspection, meta };
}

/** One page of the activity log (`get_activity_log`, 50 rows, newest first; needs `audit.activity_log`). */
export async function fetchHistory(page: number, signal: AbortSignal): Promise<ApiFetched<HistorySource[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_activity_log', { page }, { signal });
  return { data: historyRowsOf(listIn(data, 'logs')), meta };
}

/** How many rows one page of the activity log holds (the website's own number). */
export const HISTORY_PAGE_SIZE = 50;

/** The most pages a history reads: the newest 250 rows of the whole log. */
export const HISTORY_MAX_PAGES = 5;

/**
 * The activity rows about one record, for its history (needs `audit.activity_log`).
 *
 * The log takes two filters on the server, `user_id` and one `action_type`, and neither names a record (`AuditController::getActivityLog`),
 * so this reads pages from the newest until it has passed the record's rows, and stops after `HISTORY_MAX_PAGES`: rows older than that
 * are left out.
 */
export async function fetchRecordHistory(kind: WorkKind, recordId: number, signal: AbortSignal): Promise<ApiFetched<HistorySource[], AuditMeta>> {
  const own: HistorySource[] = [];
  let meta: AuditMeta | undefined;
  for (let page = 1; page <= HISTORY_MAX_PAGES; page++) {
    const answer = await fetchHistory(page, signal);
    meta = answer.meta;
    const mine = answer.data.filter((row) => row.resource_type === kind && row.resource_id === recordId);
    own.push(...mine);
    if (answer.data.length < HISTORY_PAGE_SIZE) break;
    // Newest first: when a page held rows of the record and the next holds none, they are all found.
    if (own.length > 0 && mine.length === 0) break;
  }
  return { data: own, meta };
}

// ---------------------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------------------

/** Creates an action or saves the changes to one (`save_action`). Answers its id. */
export async function saveAction(values: ActionFormValues, current: ActionEditTarget | undefined, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite<unknown>('save_action', actionPayload(values, current), { idempotencyKey });
  return idOf(data);
}

/** `update_action_status`: one of the website's four statuses. Completed stamps the completion time on the server. */
export async function changeActionStatus(id: number, status: ActionStatus, idempotencyKey?: string): Promise<void> {
  await auditWrite('update_action_status', { id, status }, { idempotencyKey });
}

export async function commentOnAction(actionId: number, comment: string, idempotencyKey?: string): Promise<void> {
  await auditWrite('add_action_comment', { action_id: actionId, comment }, { idempotencyKey });
}

/** Deletes an action with its comments, photos and linked portal task (`delete_action`). */
export async function deleteAction(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_action', { id }, { idempotencyKey });
}

/** Reports an issue or saves the changes to one (`save_issue`). Answers its id. */
export async function saveIssue(values: IssueFormValues, target: IssueSaveTarget, idempotencyKey?: string): Promise<number> {
  const { data } = await auditWrite<unknown>('save_issue', issuePayload(values, target), { idempotencyKey });
  return idOf(data);
}

/**
 * Start progress or Reopen: `save_issue` with the status, the way the website's button does it (`updateIssueStatus` in issues.js), and
 * with the place, the assignee and the due day, because the dispatcher empties those three when a body leaves them out (see
 * `issueStatusPayload`). `issue` is the issue as the server last told it. Resolving goes through `resolveIssue`, which also stamps the resolved time.
 */
export async function changeIssueStatus(issue: IssueDetail, status: Exclude<IssueStatus, 'resolved'>, idempotencyKey?: string): Promise<void> {
  await auditWrite('save_issue', issueStatusPayload(issue, status), { idempotencyKey });
}

/** `resolve_issue`: the status becomes "resolved" and the server stamps the resolved time. It takes no note. */
export async function resolveIssue(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('resolve_issue', { id }, { idempotencyKey });
}

export async function commentOnIssue(issueId: number, comment: string, idempotencyKey?: string): Promise<void> {
  await auditWrite('add_issue_comment', { issue_id: issueId, comment }, { idempotencyKey });
}

/** Deletes an issue with its comments and photos (`delete_issue`). */
export async function deleteIssue(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_issue', { id }, { idempotencyKey });
}

/** Starts an investigation or saves the changes to one (`save_investigation`). Answers its id. */
export async function saveInvestigation(values: InvestigationFormValues, id: number | undefined, idempotencyKey?: string): Promise<number> {
  const payload = investigationPayload(values);
  if (id !== undefined) payload.id = id;
  const { data } = await auditWrite<unknown>('save_investigation', payload, { idempotencyKey });
  return idOf(data);
}

/**
 * The website's one step of an investigation (Start, Submit review, Close: `updateInvStatus` in investigations.blade.php):
 * `save_investigation` with the next status, the linked issue and the lead, because the dispatcher empties those two when a body leaves
 * them out (see `investigationStepPayload`). `row` is the investigation as the server last told it.
 */
export async function stepInvestigation(row: Investigation, status: InvestigationStatus, idempotencyKey?: string): Promise<void> {
  await auditWrite('save_investigation', investigationStepPayload(row, status), { idempotencyKey });
}

export async function deleteInvestigation(id: number, idempotencyKey?: string): Promise<void> {
  await auditWrite('delete_investigation', { id }, { idempotencyKey });
}

// ---------------------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------------------

/** The two upload types this task sends. */
export type WorkPhotoType = 'action_photo' | 'issue_photo';

/**
 * Stores a photo (`POST /audit/upload`) and answers where the server put it and the id of its row.
 *
 * An issue photo is sent before the issue is saved and without an `issue_id`: it gets a row with no issue, and `save_issue` links it
 * through `photo_ids`. An action photo gets no row (the server answers `photo_id: null`): the portal has no write that ties one to an
 * action, so it would be stored as an audit file that no page can show. Until the portal has that write no form sends one: the type is
 * kept here for then.
 */
export async function uploadWorkPhoto(image: FormFileSource, type: WorkPhotoType, idempotencyKey?: string): Promise<AuditUploadResult> {
  const form = new FormData();
  form.append('type', type);
  appendFile(form, 'file', image);
  const { data } = await auditUpload(form, { idempotencyKey });
  const url = typeof data.url === 'string' ? data.url : '';
  const photoId = toId(data.photo_id);
  if (url === '') throw new Error(UNREADABLE);
  return { url, photo_id: photoId };
}
