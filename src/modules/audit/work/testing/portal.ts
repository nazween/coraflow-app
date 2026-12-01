/**
 * A stand-in for the gateway actions of corrective actions, issues and investigations, for the tests of task C-APP-AUD-03. Tests only: the
 * app never imports it. It adds to the core's stand-in gateway (`core/testing/portal.ts`) the reads and writes the core does not answer.
 *
 *   const { app, server, work } = await openWork(<ActionsScreen />, { work: { actions: [rawAction(1)] } });
 *   work.actions.push(rawAction(2));                       // what the server holds
 *   work.overrides...                                       // not needed: set portal.overrides['write:save_action'] for one answer you decide
 *
 * It answers the way the website's dispatcher does (portal AuditController.php): the website's key names, a 404 for a record that is not
 * there, a 422 for a blank comment, a save that writes only the keys the body holds and always writes the keys the dispatcher empties
 * (`dispatched`), the duplicate rule of `save_action`, the orphan-photo rule of `save_issue`, and the activity rows each
 * write logs. Every person in it is made up.
 */
import type { ReactElement } from 'react';

import { apiError, created, notFound, ok, type FakeReply, type FakeRequest, type FakeServer, type Handler } from '@/testing';

import { TEST_META } from '../../core/testing/fixtures';
import { readInput, type AuditPortal } from '../../core/testing/portal';
import { openScreen, type Opened, type OpenOptions } from '../../core/testing/open';
import { FILE } from './fixtures';

/** The state of the stand-in: the website's tables for this task, plus what it counts. */
export interface WorkState {
  actions: RowLike[];
  actionComments: RowLike[];
  /** The rows of `ca_action_photos`: photos tied to an action. */
  actionPhotos: RowLike[];
  issues: RowLike[];
  issueComments: RowLike[];
  /** The rows of `ca_issue_photos`. `issue_id` is null until `save_issue` links the photo through `photo_ids`. */
  issuePhotos: RowLike[];
  investigations: RowLike[];
  evidence: RowLike[];
  /** The inspections as `get_inspection` answers them (the row and its sections). */
  inspections: RowLike[];
  /** The activity log, as the website's table holds it. */
  activity: RowLike[];
  /** The id the next created row of any kind gets. */
  nextId: number;
  /** The id the next uploaded issue photo gets. */
  nextPhotoId: number;
  /** Every upload the stand-in received, in order. */
  uploads: Upload[];
  /** Set it to make the next uploads answer this (a refused file), as the server would. */
  refuseUpload: FakeReply | null;
  /** A promise an upload waits for before it is answered, so a test can look at a photo that is still on its way. */
  uploadGate: Promise<void> | null;
}

type RowLike = Record<string, unknown>;

export interface Upload {
  type: string;
  /** The text fields that came with the file. */
  fields: RowLike;
  /** How many parts the multipart form had (the file and the text fields). */
  parts: number;
}

/** The clock of the stand-in: Wed 25 Nov 2026, 09:00 in Maldives. */
export const NOW_TEXT = '2026-11-25 09:00:00';

const PRIORITY_ORDER = ['critical', 'high', 'medium', 'low'];

function asNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

/** Newest first by the website's text, then by id (the website's `orderByDesc('created_at')`). */
function newestFirst(a: RowLike, b: RowLike): number {
  return String(b.created_at).localeCompare(String(a.created_at)) || (asNumber(b.id) ?? 0) - (asNumber(a.id) ?? 0);
}

function rowsOf(value: unknown): RowLike[] {
  return Array.isArray(value) ? (value as RowLike[]) : [];
}

function bodyOf(request: FakeRequest): RowLike {
  return typeof request.body === 'object' && request.body !== null ? (request.body as RowLike) : {};
}

/** The website's `saveAction` turns an empty text for these into null before it writes the row. */
function blankToNull(value: unknown): unknown {
  return value === '' ? null : value;
}

/**
 * What the website's dispatcher writes for a save (`AuditController::saveAction`, `saveIssue`, `saveInvestigation`): only the keys of
 * its list that the body holds, and then `emptied` always, with null when the body left the key out or sent an empty text. So a body
 * that holds only the id and a status empties those keys on the server, which is why the app sends a record's fields with a status step.
 */
function dispatched(body: RowLike, keys: readonly string[], emptied: readonly string[]): RowLike {
  const data: RowLike = {};
  for (const name of keys) {
    if (name in body) data[name] = body[name];
  }
  for (const name of emptied) data[name] = blankToNull(data[name] ?? '');
  return data;
}

function find(rows: readonly RowLike[], id: unknown): RowLike | undefined {
  return rows.find((row) => row.id === asNumber(id));
}

/**
 * Registers the reads, the writes and the upload of this task on the fake server. The core's stand-in must already be installed
 * (`installAuditRoutes`): this one takes its state and its `overrides`. Answer with the returned `WorkState` in mind: it is the server.
 */
export function installWork(server: FakeServer, portal: AuditPortal, seed: Partial<WorkState> = {}): WorkState {
  const state: WorkState = {
    actions: seed.actions ?? [],
    actionComments: seed.actionComments ?? [],
    actionPhotos: seed.actionPhotos ?? [],
    issues: seed.issues ?? [],
    issueComments: seed.issueComments ?? [],
    issuePhotos: seed.issuePhotos ?? [],
    investigations: seed.investigations ?? [],
    evidence: seed.evidence ?? [],
    inspections: seed.inspections ?? [],
    activity: seed.activity ?? [],
    nextId: seed.nextId ?? 1000,
    nextPhotoId: seed.nextPhotoId ?? 500,
    uploads: seed.uploads ?? [],
    refuseUpload: seed.refuseUpload ?? null,
    uploadGate: seed.uploadGate ?? null,
  };
  // The core's own answers (the dashboard's open actions, the search) see the same rows.
  portal.actions = state.actions;
  portal.inspections = state.inspections;
  portal.activity = state.activity;

  /** Who is signed in, as the website's `auth()->id()` and name. */
  const who = (request: FakeRequest): { id: number | null; name: string } => {
    const user = request.user?.me.user as { id?: number; name?: string } | undefined;
    return { id: asNumber(user?.id) ?? null, name: typeof user?.name === 'string' ? user.name : 'Test Person' };
  };

  /** What the website's `logActivity` writes. */
  const log = (request: FakeRequest, action: string, resourceType: string, resourceId: unknown, details: unknown = null): void => {
    const person = who(request);
    state.activity.unshift({
      id: state.nextId++,
      user_id: person.id,
      action,
      resource_type: resourceType,
      resource_id: asNumber(resourceId),
      details_json: details,
      created_at: NOW_TEXT,
      user_name: person.name,
    });
  };

  const override = (name: string, handler: Handler): void => {
    const current = portal.overrides[name];
    if (current !== undefined) return; // a test that set its own answer first keeps it
    portal.overrides[name] = handler;
  };

  // ── Reads ──

  override('read:get_actions', (request) => {
    const { status } = readInput(request);
    let rows = [...state.actions].sort(newestFirst);
    if (typeof status === 'string' && status !== '') rows = rows.filter((row) => row.status === status);
    return ok({ actions: rows }, TEST_META);
  });

  override('read:get_action', (request) => {
    const action = find(state.actions, readInput(request).id);
    if (!action) return notFound('Not found');
    const id = action.id;
    const photos = state.actionPhotos.filter((photo) => photo.action_id === id);
    // The website adds the photos of the linked question's inspection, each with a source.
    for (const inspection of state.inspections.filter((row) => row.id === action.inspection_id)) {
      for (const section of rowsOf(inspection.sections)) {
        for (const question of rowsOf(section.questions)) {
          if (question.id !== action.answer_id) continue;
          for (const photo of rowsOf(question.photos)) photos.push({ ...photo, source: 'inspection' });
        }
      }
    }
    return ok({ action: { ...action, comments: state.actionComments.filter((comment) => comment.action_id === id), photos } }, TEST_META);
  });

  override('read:get_issues', (request) => {
    const { status, category } = readInput(request);
    let rows = [...state.issues];
    if (typeof status === 'string' && status !== '') rows = rows.filter((row) => row.status === status);
    if (typeof category === 'string' && category !== '') rows = rows.filter((row) => row.category === category);
    // Critical first, then newest: the website's `FIELD(priority, ...)` then `created_at`.
    rows.sort((a, b) => PRIORITY_ORDER.indexOf(String(a.priority)) - PRIORITY_ORDER.indexOf(String(b.priority)) || newestFirst(a, b));
    return ok({ issues: rows }, TEST_META);
  });

  override('read:get_issue', (request) => {
    const issue = find(state.issues, readInput(request).id);
    if (!issue) return notFound('Not found');
    // The website's detail query joins no location: the detail answer carries no `location_name`.
    const row: RowLike = { ...issue };
    delete row.location_name;
    return ok({ issue: { ...row, comments: state.issueComments.filter((comment) => comment.issue_id === issue.id), photos: state.issuePhotos.filter((photo) => photo.issue_id === issue.id) } }, TEST_META);
  });

  override('read:get_investigations', () => ok({ investigations: [...state.investigations].sort(newestFirst) }, TEST_META));

  override('read:get_investigation', (request) => {
    const investigation = find(state.investigations, readInput(request).id);
    if (!investigation) return notFound('Not found');
    return ok({ investigation: { ...investigation, evidence: state.evidence.filter((piece) => piece.investigation_id === investigation.id) } }, TEST_META);
  });

  override('read:get_inspection', (request) => {
    const inspection = find(state.inspections, readInput(request).id);
    return inspection ? ok({ inspection }, TEST_META) : notFound('Inspection not found');
  });

  override('read:get_activity_log', (request) => {
    const page = asNumber(readInput(request).page) ?? 1;
    const rows = [...state.activity].sort((a, b) => (asNumber(b.id) ?? 0) - (asNumber(a.id) ?? 0));
    return ok({ logs: rows.slice((page - 1) * 50, page * 50), page }, TEST_META);
  });

  // ── Actions ──

  override('write:save_action', (request) => {
    const body = bodyOf(request);
    const person = who(request);
    const data = dispatched(body, ['inspection_id', 'answer_id', 'title', 'description', 'priority', 'status', 'assigned_to', 'due_date'], ['inspection_id', 'answer_id', 'assigned_to', 'due_date']);
    let row = body.id ? find(state.actions, body.id) : undefined;
    // The website's duplicate rule: a new action for an inspection and question that already has one updates that one.
    if (!row && !body.id && data.inspection_id && data.answer_id) {
      row = state.actions.find((candidate) => candidate.inspection_id === asNumber(data.inspection_id) && candidate.answer_id === asNumber(data.answer_id));
    }
    if (row) {
      Object.assign(row, data);
    } else {
      row = { ...data, id: state.nextId++, created_by: person.id, creator_name: person.name, created_at: NOW_TEXT };
      state.actions.push(row);
    }
    log(request, 'action_saved', 'action', row.id);
    return ok({ id: row.id }, TEST_META);
  });

  override('write:update_action_status', (request) => {
    const { id, status } = bodyOf(request);
    const row = find(state.actions, id);
    // The website updates whatever is there and answers ok, also for an id that is gone.
    if (row) Object.assign(row, { status, completed_at: status === 'completed' ? NOW_TEXT : null });
    log(request, 'action_status_changed', 'action', id, JSON.stringify({ status }));
    return ok({}, TEST_META);
  });

  override('write:add_action_comment', (request) => {
    const { action_id, comment } = bodyOf(request);
    if (typeof comment !== 'string' || comment.trim() === '') return apiError('validation_failed', 'Comment cannot be empty', 422);
    const person = who(request);
    state.actionComments.push({ id: state.nextId++, action_id: asNumber(action_id), user_id: person.id, comment: comment.trim(), created_at: NOW_TEXT, user_name: person.name });
    return ok({}, TEST_META);
  });

  override('write:delete_action', (request) => {
    const { id } = bodyOf(request);
    state.actionComments = state.actionComments.filter((comment) => comment.action_id !== asNumber(id));
    state.actionPhotos = state.actionPhotos.filter((photo) => photo.action_id !== asNumber(id));
    state.actions = state.actions.filter((row) => row.id !== asNumber(id));
    portal.actions = state.actions;
    log(request, 'action_deleted', 'action', id);
    return ok({}, TEST_META);
  });

  // ── Issues ──

  override('write:save_issue', (request) => {
    const body = bodyOf(request);
    const person = who(request);
    // The dispatcher's list, and its three keys that are always written: an edit that leaves them out empties them.
    const data = dispatched(body, ['title', 'description', 'category', 'priority', 'status', 'location_id', 'assigned_to', 'due_date'], ['location_id', 'assigned_to', 'due_date']);
    let row = body.id ? find(state.issues, body.id) : undefined;
    if (row) {
      Object.assign(row, data);
    } else {
      row = { ...data, id: state.nextId++, reported_by: person.id, reporter_name: person.name, created_at: NOW_TEXT, resolved_at: null, status: data.status ?? 'open' };
      state.issues.push(row);
    }
    // The website links the photos that still have no issue.
    for (const photoId of rowsOf(body.photo_ids)) {
      const photo = find(state.issuePhotos, photoId);
      if (photo && photo.issue_id === null) photo.issue_id = row.id;
    }
    log(request, 'issue_saved', 'issue', row.id);
    return ok({ id: row.id }, TEST_META);
  });

  override('write:resolve_issue', (request) => {
    const { id } = bodyOf(request);
    const row = find(state.issues, id);
    if (row) Object.assign(row, { status: 'resolved', resolved_at: NOW_TEXT });
    log(request, 'issue_resolved', 'issue', id);
    return ok({}, TEST_META);
  });

  override('write:add_issue_comment', (request) => {
    const { issue_id, comment } = bodyOf(request);
    if (typeof comment !== 'string' || comment.trim() === '') return apiError('validation_failed', 'Comment cannot be empty', 422);
    const person = who(request);
    state.issueComments.push({ id: state.nextId++, issue_id: asNumber(issue_id), user_id: person.id, comment: comment.trim(), created_at: NOW_TEXT, user_name: person.name });
    return ok({}, TEST_META);
  });

  override('write:delete_issue', (request) => {
    const { id } = bodyOf(request);
    state.issueComments = state.issueComments.filter((comment) => comment.issue_id !== asNumber(id));
    state.issuePhotos = state.issuePhotos.filter((photo) => photo.issue_id !== asNumber(id));
    state.issues = state.issues.filter((row) => row.id !== asNumber(id));
    log(request, 'issue_deleted', 'issue', id);
    return ok({}, TEST_META);
  });

  // ── Investigations ──

  override('write:save_investigation', (request) => {
    const body = bodyOf(request);
    const person = who(request);
    let row = body.id ? find(state.investigations, body.id) : undefined;
    // The dispatcher's list, and its two keys that are always written: a step that leaves them out empties them.
    const fields = dispatched(
      body,
      ['title', 'issue_id', 'description', 'severity', 'status', 'lead_user_id', 'root_cause_category', 'root_cause_description', 'resolution'],
      ['issue_id', 'lead_user_id'],
    );
    if (body.corrective_actions_json !== undefined) fields.corrective_actions_json = JSON.stringify(body.corrective_actions_json);
    if (row) {
      Object.assign(row, fields, { updated_at: NOW_TEXT });
    } else {
      row = { ...fields, id: state.nextId++, created_by: person.id, created_at: NOW_TEXT, updated_at: NOW_TEXT };
      state.investigations.push(row);
    }
    log(request, 'investigation_saved', 'investigation', row.id);
    return ok({ id: row.id }, TEST_META);
  });

  override('write:delete_investigation', (request) => {
    const { id } = bodyOf(request);
    state.evidence = state.evidence.filter((piece) => piece.investigation_id !== asNumber(id));
    state.investigations = state.investigations.filter((row) => row.id !== asNumber(id));
    log(request, 'investigation_deleted', 'investigation', id);
    return ok({}, TEST_META);
  });

  // ── Files ──

  server.post(
    '/audit/upload',
    async (request): Promise<FakeReply> => {
      if (state.refuseUpload) return state.refuseUpload;
      if (state.uploadGate) await state.uploadGate;
      // The text fields and the file are read from the form itself: a test environment's FormData cannot list its parts.
      const form = request.form;
      const names = form ? [...form.keys()] : [];
      const fields: RowLike = {};
      for (const name of names) fields[name] = form?.get(name) ?? null;
      const type = typeof fields.type === 'string' ? fields.type : 'photo';
      state.uploads.push({ type, fields, parts: names.length });
      if (type === 'issue_photo') {
        const photoId = state.nextPhotoId++;
        state.issuePhotos.push({ id: photoId, issue_id: asNumber(fields.issue_id), file_path: `${FILE}photos/issues/upload-${photoId}.jpg`, caption: fields.caption ?? '', created_at: NOW_TEXT });
        return created({ url: `${FILE}photos/issues/upload-${photoId}.jpg`, photo_id: photoId }, TEST_META);
      }
      // An action photo (and any other type) is a stored file with no row.
      return created({ url: `${FILE}${type === 'action_photo' ? 'photos/actions' : 'photos'}/upload-${state.uploads.length}.jpg`, photo_id: null }, TEST_META);
    },
    { idempotency: 'required' },
  );

  return state;
}

export type OpenWorkOptions = Omit<OpenOptions, 'customize'> & {
  /** The rows the server starts with. */
  work?: Partial<WorkState>;
  /** Runs after the stand-in of this task is installed (a route a test wants in front of it). */
  customize?: OpenOptions['customize'];
};

export interface OpenedWork extends Opened {
  /** The server's state: change it, then make the app read again. */
  work: WorkState;
}

/** Opens one screen of this task through the core's harness, with the stand-in of this task installed. */
export async function openWork(screen: ReactElement, options: OpenWorkOptions = {}): Promise<OpenedWork> {
  const { work, customize, ...rest } = options;
  let installed: WorkState | undefined;
  const opened = await openScreen(screen, {
    ...rest,
    customize: (server, portal) => {
      installed = installWork(server, portal, work);
      customize?.(server, portal);
    },
  });
  if (installed === undefined) throw new Error('The stand-in of this task was not installed');
  return { ...opened, work: installed };
}
