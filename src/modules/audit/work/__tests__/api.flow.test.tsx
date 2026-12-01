/**
 * The reads and writes of this task against the fake server, through the app's own client (acceptance 8: "each against the fake server"):
 * what each one sends, what it reads of the answer, the key every write carries, and the refusals that come back as they are.
 */
import React from 'react';
import { act } from '@testing-library/react-native';
import { View } from 'react-native';

import type { ChangeNotice } from '@/lib/modules';
import { ok, validationFailed } from '@/testing';

import { auditWrite } from '../../api';
import { auditKeys, auditNoticeKeys } from '../../keys';
import {
  changeActionStatus,
  changeIssueStatus,
  commentOnAction,
  commentOnIssue,
  deleteAction,
  deleteInvestigation,
  deleteIssue,
  fetchAction,
  fetchActions,
  fetchHistory,
  fetchInspection,
  fetchInvestigation,
  fetchInvestigations,
  fetchIssue,
  fetchIssues,
  resolveIssue,
  saveAction,
  saveInvestigation,
  saveIssue,
  stepInvestigation,
  uploadWorkPhoto,
} from '../api';
import { ALL_ACTIONS } from '../format';
import { workKeys } from '../keys';
import { actionFormSchema, issueFormSchema, issueStatusPayload, parseIssueDetail } from '../schemas';
import { FILE, rawAction, rawActionComment, rawActionPhoto, rawInspectionDetail, rawInvestigation, rawIssue, rawIssuePhoto } from '../testing/fixtures';
import { NOW_TEXT, openWork, type OpenWorkOptions } from '../testing/portal';

const Blank = () => <View testID="blank" />;

/** Opens nothing on screen, so the app's client is signed in and pointed at the stand-in. */
const open = (options: OpenWorkOptions = {}) => openWork(<Blank />, options);

/** Wed 25 Nov 2026, 10:00 in Maldives. */
const NOW = Date.parse('2026-11-25T10:00:00+05:00');

type Opened = Awaited<ReturnType<typeof open>>;

const sent = (server: Opened['server'], match: string) => {
  const calls = server.requests(match);
  return calls[calls.length - 1];
};

/** A change notice of the audit module about one record (`id` null: the whole family). */
const notice = (entity: string, id: number | null): ChangeNotice => ({ module: 'audit', entity, id, action: 'updated', version: 0 });

/** Whether one of `keyLists` (what a notice makes stale) is a prefix of `key`, which is how the query client matches a query. */
const isStale = (key: readonly unknown[], keyLists: readonly (readonly unknown[])[]): boolean =>
  keyLists.some((listed) => listed.length <= key.length && listed.every((part, at) => part === key[at]));

describe('fetchActions', () => {
  const rows = () => [
    rawAction(1, { priority: 'high', status: 'open', due_date: '2026-11-24', created_at: '2026-11-20 08:30:00' }),
    rawAction(2, { priority: 'low', status: 'completed', due_date: '2026-11-24', created_at: '2026-11-21 08:30:00' }),
    rawAction(3, { priority: 'high', status: 'in_progress', due_date: '2026-12-01', created_at: '2026-11-22 08:30:00' }),
    rawAction(4, { priority: 'high', status: 'open', due_date: null, created_at: '2026-11-23 08:30:00' }),
  ];

  it('asks for every action, newest first, with no status and one page', async () => {
    const { server } = await open({ work: { actions: rows() } });
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    const { data, meta } = await fetchActions(ALL_ACTIONS, new AbortController().signal);
    expect(data.map((action) => action.id)).toEqual([4, 3, 2, 1]);
    expect(meta?.has_more).toBe(false);
    const call = sent(server, 'GET /audit/read/get_actions');
    expect(call.query).toEqual({});
    expect(call.bearer).toBeTruthy();
    jest.restoreAllMocks();
  });

  it('sends a real status to the server, and nothing for All and Overdue', async () => {
    const { server } = await open({ work: { actions: rows() } });
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    await fetchActions({ status: 'open', priority: 'all' }, new AbortController().signal);
    expect(sent(server, 'GET /audit/read/get_actions').query).toEqual({ status: 'open' });
    await fetchActions({ status: 'overdue', priority: 'all' }, new AbortController().signal);
    expect(sent(server, 'GET /audit/read/get_actions').query).toEqual({});
    await fetchActions({ status: 'all', priority: 'high' }, new AbortController().signal);
    expect(sent(server, 'GET /audit/read/get_actions').query).toEqual({});
    jest.restoreAllMocks();
  });

  it('keeps the late ones for Overdue and the priority asked for', async () => {
    await open({ work: { actions: rows() } });
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    const signal = new AbortController().signal;
    expect((await fetchActions({ status: 'overdue', priority: 'all' }, signal)).data.map((action) => action.id)).toEqual([1]);
    expect((await fetchActions({ status: 'overdue', priority: 'low' }, signal)).data).toEqual([]);
    expect((await fetchActions({ status: 'all', priority: 'high' }, signal)).data.map((action) => action.id)).toEqual([4, 3, 1]);
    jest.restoreAllMocks();
  });

  it('drops a row the server sends without an id', async () => {
    await open({ work: { actions: [{ title: 'No id' }, ...rows()] } });
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    expect((await fetchActions(ALL_ACTIONS, new AbortController().signal)).data).toHaveLength(4);
    jest.restoreAllMocks();
  });
});

describe('fetchAction, fetchIssue, fetchInvestigation', () => {
  it('reads one action with its comments, its own photos and the linked question\'s inspection photos', async () => {
    await open({
      work: {
        actions: [rawAction(3)],
        actionComments: [rawActionComment(8, { action_id: 3 })],
        actionPhotos: [rawActionPhoto(4, { action_id: 3 })],
        inspections: [rawInspectionDetail(31)],
      },
    });
    const { data, meta } = await fetchAction(3, new AbortController().signal);
    expect(data.id).toBe(3);
    expect(data.comments.map((comment) => comment.id)).toEqual([8]);
    expect(data.photos.map((photo) => [photo.id, photo.source])).toEqual([[4, null], [61, 'inspection']]);
    expect(meta?.tz).toBe('Indian/Maldives');
  });

  it('asks for the record by its id', async () => {
    const { server } = await open({ work: { actions: [rawAction(3)], issues: [rawIssue(5)], investigations: [rawInvestigation(6)] } });
    const signal = new AbortController().signal;
    await fetchAction(3, signal);
    await fetchIssue(5, signal);
    await fetchInvestigation(6, signal);
    expect(server.requests('GET /audit/read/get_action').map((call) => call.query)).toEqual([{ id: '3' }]);
    expect(server.requests('GET /audit/read/get_issue').map((call) => call.query)).toEqual([{ id: '5' }]);
    expect(server.requests('GET /audit/read/get_investigation').map((call) => call.query)).toEqual([{ id: '6' }]);
  });

  it('passes the server\'s 404 on when the record is gone', async () => {
    await open();
    await expect(fetchAction(99, new AbortController().signal)).rejects.toMatchObject({ status: 404 });
    await expect(fetchIssue(99, new AbortController().signal)).rejects.toMatchObject({ status: 404 });
    await expect(fetchInvestigation(99, new AbortController().signal)).rejects.toMatchObject({ status: 404 });
  });

  it('says so when the answer cannot be read', async () => {
    const { portal } = await open();
    portal.overrides['read:get_action'] = ok({ action: null });
    await expect(fetchAction(1, new AbortController().signal)).rejects.toThrow("We couldn't read that answer. Try again.");
  });
});

describe('fetchIssues and fetchInvestigations', () => {
  it('sends the status and the category, and nothing for All', async () => {
    const { server } = await open({ work: { issues: [rawIssue(1), rawIssue(2, { status: 'resolved', category: 'safety' })] } });
    const signal = new AbortController().signal;
    const all = (await fetchIssues({ status: 'all', category: 'all' }, signal)).data;
    expect(all.map((issue) => issue.id)).toEqual([2, 1]);
    await fetchIssues({ status: 'resolved', category: 'safety' }, signal);
    expect(server.requests('GET /audit/read/get_issues').map((call) => call.query)).toEqual([{}, { status: 'resolved', category: 'safety' }]);
  });

  it('reads the investigations and the inspection an action came from', async () => {
    await open({ work: { investigations: [rawInvestigation(2), rawInvestigation(1)], inspections: [rawInspectionDetail(31)] } });
    const signal = new AbortController().signal;
    expect((await fetchInvestigations(signal)).data.map((investigation) => investigation.id)).toEqual([2, 1]);
    const { data } = await fetchInspection(31, signal);
    expect(data.title).toBe('Manager on Duty - 21 Nov 2026');
    expect(data.sections[0].questions[0].label).toBe('Are the fridge temperatures logged?');
  });
});

describe('fetchHistory', () => {
  it('asks for a page of the activity log and keeps the details of each row', async () => {
    await open({ work: { activity: [{ id: 12, user_id: 7, user_name: 'Test Person 7', action: 'action_status_changed', resource_type: 'action', resource_id: 3, details_json: '{"status":"completed"}', created_at: NOW_TEXT }] } });
    const { data } = await fetchHistory(1, new AbortController().signal);
    expect(data).toHaveLength(1);
    expect(data[0].details_json).toEqual({ status: 'completed' });
  });
});

describe('the writes', () => {
  const values = actionFormSchema.parse({ title: 'Replace the pool ladder', description: 'Rust on the steps', priority: 'high', due_date: '2026-12-01', assigned_to: 7 });

  it('sends a new action as open and answers its id', async () => {
    const { server, work } = await open();
    let id = 0;
    await act(async () => {
      id = await saveAction(values, undefined);
    });
    expect(id).toBe(1000);
    expect(work.actions).toHaveLength(1);
    const call = sent(server, 'POST /audit/write/save_action');
    expect(call.body).toEqual({ title: 'Replace the pool ladder', description: 'Rust on the steps', priority: 'high', due_date: '2026-12-01', assigned_to: 7, status: 'open' });
    expect(call.idempotencyKey).toBeTruthy();
    expect(work.activity[0]).toMatchObject({ action: 'action_saved', resource_type: 'action', resource_id: 1000 });
  });

  it('sends an edit with the id, and keeps the status, the inspection and the question', async () => {
    const { server, work } = await open({ work: { actions: [rawAction(9, { status: 'on_hold' })] } });
    await act(async () => {
      await saveAction({ ...values, assigned_to: null }, { id: 9, status: 'on_hold', inspection_id: 31, answer_id: 412 });
    });
    expect(sent(server, 'POST /audit/write/save_action').body).toEqual({
      id: 9,
      title: 'Replace the pool ladder',
      description: 'Rust on the steps',
      priority: 'high',
      due_date: '2026-12-01',
      assigned_to: '',
      status: 'on_hold',
      inspection_id: 31,
      answer_id: 412,
    });
    expect(work.actions).toHaveLength(1);
    expect(work.actions[0]).toMatchObject({ id: 9, status: 'on_hold', assigned_to: null });
  });

  it('changes the status, adds a comment and deletes, each with its own field names', async () => {
    const { server, work } = await open({ work: { actions: [rawAction(9)], actionComments: [], actionPhotos: [] } });
    await act(async () => {
      await changeActionStatus(9, 'completed');
      await commentOnAction(9, '  Ordered the part ');
    });
    expect(work.actions[0]).toMatchObject({ status: 'completed', completed_at: NOW_TEXT });
    expect(work.actionComments[0]).toMatchObject({ action_id: 9, comment: 'Ordered the part' });
    expect(server.requests('POST /audit/write/update_action_status').map((call) => call.body)).toEqual([{ id: 9, status: 'completed' }]);
    expect(server.requests('POST /audit/write/add_action_comment').map((call) => call.body)).toEqual([{ action_id: 9, comment: '  Ordered the part ' }]);
    await act(async () => {
      await deleteAction(9);
    });
    expect(work.actions).toEqual([]);
    expect(work.actionComments).toEqual([]);
    expect(sent(server, 'POST /audit/write/delete_action').body).toEqual({ id: 9 });
  });

  it('refuses to pretend a blank comment was added: the server\'s 422 comes back', async () => {
    await open();
    await expect(commentOnAction(9, '   ')).rejects.toMatchObject({ status: 422 });
  });

  it('uses the key a screen keeps for a second try, and a new one otherwise', async () => {
    const { server } = await open({ work: { actions: [rawAction(9)] } });
    await act(async () => {
      await changeActionStatus(9, 'in_progress', 'key-kept-by-the-screen');
      await changeActionStatus(9, 'on_hold');
    });
    expect(server.requests('POST /audit/write/update_action_status').map((call) => call.idempotencyKey)).toEqual(['key-kept-by-the-screen', expect.any(String)]);
  });
});

describe('the writes of an issue', () => {
  const values = issueFormSchema.parse({ title: 'Cold aisle door left open', description: '', category: 'maintenance', priority: 'low', location_id: 1, assigned_to: null, due_date: '' });

  it('reports an issue and links the photos uploaded for it', async () => {
    const { server, work } = await open({ work: { issuePhotos: [rawIssuePhoto(12, { issue_id: null }), rawIssuePhoto(13, { issue_id: null })] } });
    let id = 0;
    await act(async () => {
      id = await saveIssue(values, { photoIds: [12, 13] });
    });
    expect(id).toBe(1000);
    expect(sent(server, 'POST /audit/write/save_issue').body).toEqual({
      title: 'Cold aisle door left open',
      description: '',
      category: 'maintenance',
      priority: 'low',
      location_id: 1,
      assigned_to: '',
      due_date: '',
      photo_ids: [12, 13],
    });
    // The website's dispatcher stores an empty text for these as null.
    expect(work.issues[0]).toMatchObject({ id: 1000, assigned_to: null, due_date: null });
    expect(work.issuePhotos.map((photo) => photo.issue_id)).toEqual([1000, 1000]);
  });

  it('starts progress, resolves, comments and deletes', async () => {
    const { server, work } = await open({ work: { issues: [rawIssue(4)], issueComments: [] } });
    const issue = parseIssueDetail(rawIssue(4));
    if (issue === null) throw new Error('The fixture did not read as an issue');
    await act(async () => {
      await changeIssueStatus(issue, 'in_progress');
      await commentOnIssue(4, 'Waiting for the supplier');
      await resolveIssue(4);
    });
    expect(work.issues[0]).toMatchObject({ status: 'resolved', resolved_at: NOW_TEXT });
    expect(work.issueComments[0]).toMatchObject({ issue_id: 4, comment: 'Waiting for the supplier' });
    // The step sends the status with the three fields the server would empty; a null one is left out.
    expect(server.requests('POST /audit/write/save_issue').map((call) => call.body)).toEqual([
      { id: 4, status: 'in_progress', location_id: 1 },
    ]);
    expect(server.requests('POST /audit/write/add_issue_comment').map((call) => call.body)).toEqual([{ issue_id: 4, comment: 'Waiting for the supplier' }]);
    expect(server.requests('POST /audit/write/resolve_issue').map((call) => call.body)).toEqual([{ id: 4 }]);
    await act(async () => {
      await deleteIssue(4);
    });
    expect(work.issues).toEqual([]);
    expect(sent(server, 'POST /audit/write/delete_issue').body).toEqual({ id: 4 });
  });

  // The two below pin the portal's dispatcher in the stand-in, which is why a status step sends the record's fields.
  it('the dispatcher empties the place, the assignee and the due day of an issue when a save_issue body holds only the id and the status', async () => {
    const { work } = await open({ work: { issues: [rawIssue(4, { assigned_to: 8, due_date: '2026-12-01' })] } });
    await act(async () => {
      await auditWrite('save_issue', { id: 4, status: 'in_progress' });
    });
    expect(work.issues[0]).toMatchObject({ id: 4, status: 'in_progress', title: 'Test issue 4', location_id: null, assigned_to: null, due_date: null });
  });

  it('the dispatcher empties the lead and the linked issue of an investigation when a save_investigation body holds only the id and the status', async () => {
    const { work } = await open({ work: { investigations: [rawInvestigation(7, { issue_id: 5 })] } });
    await act(async () => {
      await auditWrite('save_investigation', { id: 7, status: 'in_progress' });
    });
    expect(work.investigations[0]).toMatchObject({ id: 7, status: 'in_progress', title: 'Test investigation 7', issue_id: null, lead_user_id: null });
  });

  it('a status step of an issue leaves out what is null and keeps the rest', async () => {
    const issue = parseIssueDetail(rawIssue(4, { assigned_to: 8, due_date: '2026-12-01' }));
    if (issue === null) throw new Error('The fixture did not read as an issue');
    expect(issueStatusPayload(issue, 'open')).toEqual({
      id: 4,
      status: 'open',
      location_id: 1,
      assigned_to: 8,
      due_date: '2026-12-01',
    });
  });
});

describe('the writes of an investigation', () => {
  const values = { title: 'Why the chiller tripped', severity: 'critical' as const, issue_id: 5, lead_user_id: null, description: 'Trip at 02:10', root_cause_category: 'Equipment' as const, root_cause_description: 'Relay stuck', resolution: '' };

  it('starts one, steps it and deletes it', async () => {
    const { server, work } = await open();
    let id = 0;
    await act(async () => {
      id = await saveInvestigation(values, undefined);
    });
    expect(id).toBe(1000);
    expect(sent(server, 'POST /audit/write/save_investigation').body).toEqual(values);
    // The step is sent from the investigation as the server tells it, with only the linked issue and the lead: there is no lead, so
    // that key is left out.
    const row = (await fetchInvestigation(1000, new AbortController().signal)).data;
    await act(async () => {
      await stepInvestigation(row, 'in_progress');
    });
    expect(work.investigations[0]).toMatchObject({ id: 1000, status: 'in_progress', issue_id: 5, updated_at: NOW_TEXT });
    expect(sent(server, 'POST /audit/write/save_investigation').body).toEqual({
      id: 1000,
      status: 'in_progress',
      issue_id: 5,
    });
    // What the step leaves out stays as it is on the server.
    expect(work.investigations[0]).toMatchObject({ title: 'Why the chiller tripped', severity: 'critical', root_cause_category: 'Equipment', root_cause_description: 'Relay stuck' });
    await act(async () => {
      await deleteInvestigation(1000);
    });
    expect(work.investigations).toEqual([]);
    expect(sent(server, 'POST /audit/write/delete_investigation').body).toEqual({ id: 1000 });
  });

  it('sends the id of the investigation it edits', async () => {
    const { server } = await open({ work: { investigations: [rawInvestigation(7)] } });
    await act(async () => {
      await saveInvestigation(values, 7);
    });
    expect(sent(server, 'POST /audit/write/save_investigation').body).toEqual({ ...values, id: 7 });
  });
});

describe('the photos', () => {
  const IMAGE = { uri: 'file:///cache/ImagePicker/issue.jpg', name: 'issue.jpg', type: 'image/jpeg', size: 240_000 };

  it('uploads an issue photo with its type and no issue: the server answers the row it made', async () => {
    const { server, work } = await open();
    let result: Awaited<ReturnType<typeof uploadWorkPhoto>> | null = null;
    await act(async () => {
      result = await uploadWorkPhoto(IMAGE, 'issue_photo');
    });
    expect(result).toEqual({ url: `${FILE}photos/issues/upload-500.jpg`, photo_id: 500 });
    // The form holds the file and its type, and nothing that ties it to an issue before the issue exists. (A test environment's
    // FormData keeps a file only as text, so the file's own fields are not compared.)
    expect(work.uploads[0]).toMatchObject({ type: 'issue_photo', fields: { type: 'issue_photo' } });
    expect(work.uploads[0].fields).toHaveProperty('file');
    expect(work.uploads[0].fields).not.toHaveProperty('issue_id');
    expect(work.uploads[0].parts).toBe(2);
    const call = sent(server, 'POST /audit/upload');
    expect(call.idempotencyKey).toBeTruthy();
  });

  it('uploads an action photo the same way; the server stores the file and makes no row', async () => {
    const { work } = await open();
    let result: Awaited<ReturnType<typeof uploadWorkPhoto>> | null = null;
    await act(async () => {
      result = await uploadWorkPhoto(IMAGE, 'action_photo', 'one-key-for-one-photo');
    });
    expect(result).toEqual({ url: `${FILE}photos/actions/upload-1.jpg`, photo_id: null });
    expect(work.uploads[0].type).toBe('action_photo');
  });

  it('shows the server\'s refusal of a file', async () => {
    const { work } = await open({ work: { refuseUpload: validationFailed({ file: ['File too large. Maximum 10MB'] }) } });
    await expect(uploadWorkPhoto(IMAGE, 'issue_photo')).rejects.toMatchObject({ status: 422, fields: { file: ['File too large. Maximum 10MB'] } });
    expect(work.uploads).toEqual([]);
  });
});

describe('the keys the screens read under', () => {
  it('are the core\'s, so a notice of the module reaches them', () => {
    expect(auditKeys.actions({ status: 'open' })[0]).toBe('audit');
    expect(auditKeys.action(3)).toEqual(['audit', 'action', 3]);
    expect(auditKeys.issue(3)).toEqual(['audit', 'issue', 3]);
    expect(auditKeys.investigation(3)).toEqual(['audit', 'investigation', 3]);
  });

  it('a record\'s history sits under the record\'s own key, so only a notice about that record makes it stale', () => {
    expect(workKeys.history('action', 3)).toEqual(['audit', 'action', 3, 'history']);
    expect(workKeys.history('issue', 3)).toEqual(['audit', 'issue', 3, 'history']);
    expect(workKeys.history('investigation', 3)).toEqual(['audit', 'investigation', 3, 'history']);
    expect(workKeys.history('action', 3).slice(0, 3)).toEqual([...auditKeys.action(3)]);
    // A notice about one action (the core's key of that action) reaches its history; one about another action does not.
    expect(isStale(workKeys.history('action', 3), auditNoticeKeys(notice('action', 3)))).toBe(true);
    expect(isStale(workKeys.history('action', 3), auditNoticeKeys(notice('action', 4)))).toBe(false);
    expect(isStale(workKeys.history('action', 3), auditNoticeKeys(notice('inspection', 3)))).toBe(false);
    expect(isStale(workKeys.history('action', 3), auditNoticeKeys(notice('issue', 3)))).toBe(false);
    expect(isStale(workKeys.history('action', 3), auditNoticeKeys(notice('action', null)))).toBe(true);
  });
});
