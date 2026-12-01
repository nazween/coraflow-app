/**
 * The three offline writes of CoraAudit through the real outbox of the harness: the entries the runner enqueues, what each handler does with
 * the server's answer, and what is kept in rejections.ts for the runner (acceptance 3).
 */
import React from 'react';
import { View } from 'react-native';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react-native';

import type { OutboxEntry } from '@/lib/outbox';
import { apiError, conflict, createFakeServer, ok, renderWithApp, validationFailed, type FakeServer } from '@/testing';

import manifest from '../module';
import {
  ANSWERS_SAVE_KIND,
  CAPTION_MAX_LENGTH,
  INSPECTION_COMPLETE_KIND,
  MAX_ANSWERS_PER_BATCH,
  PHOTO_UPLOAD_KIND,
  answersSaveEntry,
  answersSaveHandler,
  batchAnswers,
  bindAuditClient,
  completeEntry,
  inspectionCompleteHandler,
  inspectionIdOfEntry,
  photoUploadEntry,
  photoUploadHandler,
  rejectionReasonOf,
  resetAuditOutbox,
  type AnswerInput,
} from '../outbox';
import { auditKeys } from '../keys';
import { wipeUserData } from '@/lib/storage';
import { LOCKED_SENTENCE, MISSING_SENTENCE, clearInspectionRejection, getInspectionRejection, listInspectionRejections, recordInspectionRejection, resetInspectionRejections } from '../rejections';
import { TEST_META } from '../core/testing/portal';

afterEach(() => {
  resetAuditOutbox();
  resetInspectionRejections();
});

const answers = (n: number): AnswerInput[] => Array.from({ length: n }, (_, i) => ({ question_id: i + 1, answer_value: 'Yes', score: 1 }));

describe('the entries the runner enqueues', () => {
  it('makes a batch of answers for save_answers, with the mode', () => {
    expect(answersSaveEntry(12, [{ question_id: 3, answer_value: 'No', score: 0, is_flagged: 1, notes: 'Wet' }])).toEqual({
      module: 'audit',
      kind: ANSWERS_SAVE_KIND,
      method: 'POST',
      path: '/audit/write/save_answers',
      body: { inspection_id: 12, answers: [{ question_id: 3, answer_value: 'No', score: 0, is_flagged: 1, notes: 'Wet' }], mode: 'answers' },
      dependsOn: undefined,
    });
    expect(answersSaveEntry(12, answers(1), { mode: 'defaults' }).body).toMatchObject({ mode: 'defaults' });
  });

  it('splits answers into requests of at most 300, and keeps the last answer of a question sent twice', () => {
    const batches = batchAnswers(answers(650));
    expect(batches.map((batch) => batch.length)).toEqual([MAX_ANSWERS_PER_BATCH, MAX_ANSWERS_PER_BATCH, 50]);
    expect(MAX_ANSWERS_PER_BATCH).toBe(300);
    const twice = batchAnswers([
      { question_id: 1, answer_value: 'Yes' },
      { question_id: 2, answer_value: 'No' },
      { question_id: 1, answer_value: 'N/A' },
    ]);
    expect(twice).toEqual([[{ question_id: 1, answer_value: 'N/A' }, { question_id: 2, answer_value: 'No' }]]);
    expect(batchAnswers([])).toEqual([]);
  });

  it('makes a photo upload: the file in files, the text fields in the body', () => {
    const entry = photoUploadEntry({ inspectionId: 12, questionId: 31, answerId: 90, caption: '  Wet floor  ', file: { uri: 'file:///cache/a.jpg', name: 'a.jpg', type: 'image/jpeg' }, dependsOn: 'entry-1' });
    expect(entry).toMatchObject({ module: 'audit', kind: PHOTO_UPLOAD_KIND, method: 'POST', path: '/audit/upload', dependsOn: 'entry-1' });
    expect(entry.files).toEqual([{ field: 'file', uri: 'file:///cache/a.jpg', name: 'a.jpg', type: 'image/jpeg' }]);
    expect(entry.body).toEqual({ type: 'inspection_photo', inspection_id: '12', question_id: '31', answer_id: '90', caption: 'Wet floor' });
    expect(photoUploadEntry({ inspectionId: 1, questionId: 2, file: { uri: 'u', name: 'n', type: 't' } }).body).toEqual({ type: 'inspection_photo', inspection_id: '1', question_id: '2' });
  });

  it('makes a Complete that names the inspection as inspection_id, as the website\'s dispatcher reads it', () => {
    expect(completeEntry(12)).toMatchObject({ kind: INSPECTION_COMPLETE_KIND, method: 'POST', path: '/audit/write/complete_inspection', body: { inspection_id: 12 } });
    expect(completeEntry(12, { notes: ' Done ', dependsOn: 'x' })).toMatchObject({ body: { inspection_id: 12, notes: 'Done' }, dependsOn: 'x' });
  });

  it('finds the inspection an entry is about, in a JSON body and in the text fields of a multipart one', () => {
    expect(inspectionIdOfEntry({ body: { inspection_id: 12 } })).toBe(12);
    expect(inspectionIdOfEntry({ body: { inspection_id: '12' } })).toBe(12);
    expect(inspectionIdOfEntry({ body: null })).toBeNull();
    expect(inspectionIdOfEntry({ body: { inspection_id: 'x' } })).toBeNull();
    expect(inspectionIdOfEntry({ body: 'x' })).toBeNull();
  });
});

function entryFor(over: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 'e1',
    userId: 'u1',
    module: 'audit',
    kind: INSPECTION_COMPLETE_KIND,
    method: 'POST',
    path: '/audit/write/complete_inspection',
    body: { inspection_id: 12 },
    files: [],
    dependsOn: null,
    notBefore: null,
    createdAt: 0,
    attempts: 1,
    nextAt: null,
    state: 'sending',
    lastError: null,
    ...over,
  };
}

describe('the handlers, one at a time', () => {
  it('asks again for the inspection, the lists and the dashboard when a Complete is done', async () => {
    const client = new QueryClient();
    const keys = [auditKeys.inspection(12), auditKeys.inspection(13), auditKeys.inspections({ status: 'completed' }), auditKeys.dashboard(), auditKeys.templates()];
    for (const key of keys) client.setQueryData(key, { data: {}, meta: {} });
    bindAuditClient(client);
    await inspectionCompleteHandler.onDone?.(entryFor(), { score: '88.00' });
    await waitFor(() => expect(client.getQueryState(auditKeys.inspection(12))?.isInvalidated).toBe(true));
    expect(client.getQueryState(auditKeys.inspections({ status: 'completed' }))?.isInvalidated).toBe(true);
    expect(client.getQueryState(auditKeys.dashboard())?.isInvalidated).toBe(true);
    // Another inspection and the templates are not touched by this Complete.
    expect(client.getQueryState(auditKeys.inspection(13))?.isInvalidated).toBe(false);
    expect(client.getQueryState(auditKeys.templates())?.isInvalidated).toBe(false);
  });

  it('asks again for that one inspection when a batch of answers is stored', async () => {
    const client = new QueryClient();
    for (const key of [auditKeys.inspection(12), auditKeys.inspection(13), auditKeys.dashboard(), auditKeys.inspections()]) client.setQueryData(key, { data: {}, meta: {} });
    bindAuditClient(client);
    await answersSaveHandler.onDone?.(entryFor({ kind: ANSWERS_SAVE_KIND, path: '/audit/write/save_answers' }), { saved: [3], rejected: [] });
    await waitFor(() => expect(client.getQueryState(auditKeys.inspection(12))?.isInvalidated).toBe(true));
    // Only the inspection the batch was about: another inspection, the lists and the dashboard are left alone.
    expect(client.getQueryState(auditKeys.inspection(13))?.isInvalidated).toBe(false);
    expect(client.getQueryState(auditKeys.dashboard())?.isInvalidated).toBe(false);
    expect(client.getQueryState(auditKeys.inspections())?.isInvalidated).toBe(false);
  });

  it('asks again for that one inspection when its photo is stored', async () => {
    const client = new QueryClient();
    for (const key of [auditKeys.inspection(40), auditKeys.inspection(41)]) client.setQueryData(key, { data: {}, meta: {} });
    bindAuditClient(client);
    await photoUploadHandler.onDone?.(entryFor({ kind: PHOTO_UPLOAD_KIND, path: '/audit/upload', body: { inspection_id: '40', question_id: '3' } }), { url: 'https://portal.example.test/audit/photos/a.jpg', photo_id: 5 });
    await waitFor(() => expect(client.getQueryState(auditKeys.inspection(40))?.isInvalidated).toBe(true));
    expect(client.getQueryState(auditKeys.inspection(41))?.isInvalidated).toBe(false);
  });

  it('reads the answers the server now holds into the inspection that is on screen (a mounted query is asked again)', async () => {
    const client = new QueryClient();
    let reads = 0;
    const observer = new QueryObserver(client, {
      queryKey: auditKeys.inspection(12),
      queryFn: async () => {
        reads += 1;
        return { data: { id: 12, answers: reads }, meta: {} };
      },
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => {});
    await waitFor(() => expect(reads).toBe(1));
    bindAuditClient(client);
    await answersSaveHandler.onDone?.(entryFor({ kind: ANSWERS_SAVE_KIND }), { saved: [3], rejected: [] });
    await waitFor(() => expect(observer.getCurrentResult().data?.data).toMatchObject({ answers: 2 }));
    unsubscribe();
  });

  it('does nothing, and does not throw, when no screen has bound a client yet', async () => {
    resetAuditOutbox();
    await expect(Promise.resolve(inspectionCompleteHandler.onDone?.(entryFor(), {}))).resolves.toBeUndefined();
    await expect(Promise.resolve(answersSaveHandler.onDone?.(entryFor({ kind: ANSWERS_SAVE_KIND }), {}))).resolves.toBeUndefined();
    await expect(Promise.resolve(photoUploadHandler.onDone?.(entryFor({ kind: PHOTO_UPLOAD_KIND }), {}))).resolves.toBeUndefined();
  });

  it('has onDone and onRejected for each of the three kinds the runner enqueues', () => {
    for (const handler of [answersSaveHandler, photoUploadHandler, inspectionCompleteHandler]) {
      expect(typeof handler.onDone).toBe('function');
      expect(typeof handler.onRejected).toBe('function');
    }
  });
});

describe('through the outbox', () => {
  async function setup(routes: (server: FakeServer) => void) {
    const server = createFakeServer();
    routes(server);
    const app = await renderWithApp(<View />, { session: 'employee', caps: ['audit.access', 'audit.inspections'], server, manifests: [manifest] });
    bindAuditClient(app.client);
    return { app, server };
  }

  const settle = async (app: Awaited<ReturnType<typeof setup>>['app']) => {
    await act(async () => {
      await app.flush();
    });
  };

  it('sends a batch of answers once, to save_answers, with the idempotency key of the entry', async () => {
    const { app, server } = await setup((s) => {
      s.post('/audit/write/save_answers', ok({ saved: [1, 2], rejected: [] }, TEST_META), { idempotency: 'required' });
    });
    const id = await app.outbox()!.enqueue(answersSaveEntry(12, answers(2)));
    await waitFor(() => expect(server.applied('POST /audit/write/save_answers')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/save_answers');
    expect(sent.idempotencyKey).toBe(id);
    expect(sent.body).toEqual({ inspection_id: 12, answers: answers(2), mode: 'answers' });
    expect(listInspectionRejections()).toEqual([]);
  });

  it('sends a photo as multipart to /audit/upload, with the text fields', async () => {
    let seen: FormData | null = null;
    const { app, server } = await setup((s) => {
      s.post(
        '/audit/upload',
        (request) => {
          seen = request.form;
          return ok({ url: 'https://portal.example.test/audit/photos/a.jpg', photo_id: 5 }, TEST_META);
        },
        { idempotency: 'required' },
      );
    });
    await app.outbox()!.enqueue(photoUploadEntry({ inspectionId: 12, questionId: 31, file: { uri: 'file:///cache/a.jpg', name: 'a.jpg', type: 'image/jpeg' } }));
    await waitFor(() => expect(server.applied('POST /audit/upload')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/upload');
    const form = seen as FormData | null;
    expect(form).not.toBeNull();
    expect(form?.get('type')).toBe('inspection_photo');
    expect(form?.get('inspection_id')).toBe('12');
    expect(form?.get('question_id')).toBe('31');
    expect([...(form?.keys() ?? [])].sort()).toEqual(['file', 'inspection_id', 'question_id', 'type']);
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('asks again for the inspection when its Complete is done', async () => {
    const { app, server } = await setup((s) => {
      s.post('/audit/write/complete_inspection', ok({ score: '88.00' }, TEST_META), { idempotency: 'required' });
    });
    app.client.setQueryData(auditKeys.inspection(12), { data: { id: 12 }, meta: {} });
    await app.outbox()!.enqueue(completeEntry(12));
    await waitFor(() => expect(server.applied('POST /audit/write/complete_inspection')).toHaveLength(1));
    await waitFor(() => expect(app.client.getQueryState(auditKeys.inspection(12))?.isInvalidated).toBe(true));
  });

  it('keeps an inspection_locked refusal for the runner, with the server\'s sentence', async () => {
    const { app, server } = await setup((s) => {
      s.post('/audit/write/save_answers', conflict('inspection_locked', 'Completed by someone else.'), { idempotency: 'required' });
    });
    await app.outbox()!.enqueue(answersSaveEntry(12, answers(1)));
    await waitFor(() => expect(getInspectionRejection(12)).not.toBeNull());
    expect(getInspectionRejection(12)).toEqual({ kind: ANSWERS_SAVE_KIND, inspection_id: 12, reason: 'inspection_locked', message: 'Completed by someone else.' });
    // The server was asked once, and the outbox does not ask again: a 409 is final.
    expect(server.requests('POST /audit/write/save_answers')).toHaveLength(1);
    expect(server.requests('POST /audit/write/save_answers')[0].status).toBe(409);
  });

  it('keeps an inspection_missing refusal of a photo, keyed by the inspection in its text fields', async () => {
    const { app } = await setup((s) => {
      s.post('/audit/upload', apiError('not_found', 'That inspection is gone.', 404, { reason: 'inspection_missing' }), { idempotency: 'required' });
    });
    await app.outbox()!.enqueue(photoUploadEntry({ inspectionId: 40, questionId: 1, file: { uri: 'file:///cache/b.jpg', name: 'b.jpg', type: 'image/jpeg' } }));
    await waitFor(() => expect(getInspectionRejection(40)).not.toBeNull());
    expect(getInspectionRejection(40)).toMatchObject({ kind: PHOTO_UPLOAD_KIND, reason: 'inspection_missing', message: 'That inspection is gone.' });
  });

  it('keeps the refusal of a Complete that was locked, so the runner reacts even if it mounts later', async () => {
    const { app } = await setup((s) => {
      s.post('/audit/write/complete_inspection', conflict('inspection_locked', LOCKED_SENTENCE), { idempotency: 'required' });
    });
    await app.outbox()!.enqueue(completeEntry(7));
    await waitFor(() => expect(getInspectionRejection(7)).not.toBeNull());
    expect(getInspectionRejection(7)).toMatchObject({ kind: INSPECTION_COMPLETE_KIND, inspection_id: 7, reason: 'inspection_locked', message: LOCKED_SENTENCE });
    await settle(app);
  });

  it('uses its own words when a refusal comes with no sentence', async () => {
    for (const [reason, words] of [['inspection_locked', LOCKED_SENTENCE], ['inspection_missing', MISSING_SENTENCE]] as const) {
      await answersSaveHandler.onRejected?.(entryFor({ kind: ANSWERS_SAVE_KIND, body: { inspection_id: 31 } }), { status: reason === 'inspection_locked' ? 409 : 404, reason, message: '   ' });
      expect(getInspectionRejection(31)?.message).toBe(words);
      resetInspectionRejections();
    }
  });

  it('keeps a Complete of an inspection that is gone as inspection_missing: the website answers a bare "Not found", the app says which inspection', async () => {
    bindAuditClient(new QueryClient());
    await inspectionCompleteHandler.onRejected?.(entryFor({ body: { inspection_id: 44 } }), { status: 404, code: 'not_found', message: 'Not found' });
    expect(getInspectionRejection(44)).toEqual({ kind: INSPECTION_COMPLETE_KIND, inspection_id: 44, reason: 'inspection_missing', message: MISSING_SENTENCE });
    resetInspectionRejections();
    await inspectionCompleteHandler.onRejected?.(entryFor({ body: { inspection_id: 45 } }), { status: 404, code: 'not_found', message: 'Inspection not found.' });
    expect(getInspectionRejection(45)?.message).toBe(MISSING_SENTENCE);
    // A sentence of its own from the server is kept.
    await inspectionCompleteHandler.onRejected?.(entryFor({ body: { inspection_id: 46 } }), { status: 404, code: 'not_found', message: 'This inspection was removed by an administrator.' });
    expect(getInspectionRejection(46)?.message).toBe('This inspection was removed by an administrator.');
  });

  it('keeps no rejection for a 404 that is about something else', async () => {
    // An upload whose answer row is gone (answer_missing), and a save whose questions are stale, are said and not stored.
    await photoUploadHandler.onRejected?.(entryFor({ kind: PHOTO_UPLOAD_KIND, path: '/audit/upload' }), { status: 404, code: 'not_found', reason: 'answer_missing', message: 'That answer no longer exists.' });
    await answersSaveHandler.onRejected?.(entryFor({ kind: ANSWERS_SAVE_KIND, body: { inspection_id: 50 } }), { status: 409, code: 'conflict', reason: 'stale_question', message: 'Reload the inspection.' });
    expect(listInspectionRejections()).toEqual([]);
  });

  it('reads the reason of a refusal the way the runner needs it', () => {
    const complete = { kind: INSPECTION_COMPLETE_KIND };
    const batch = { kind: ANSWERS_SAVE_KIND };
    expect(rejectionReasonOf(complete, { status: 404 })).toBe('inspection_missing');
    // A Complete names only its inspection, so every 404 it gets is about that inspection.
    expect(rejectionReasonOf(complete, { status: 404, reason: 'answer_missing' })).toBe('inspection_missing');
    expect(rejectionReasonOf(batch, { status: 404 })).toBeNull();
    expect(rejectionReasonOf(batch, { status: 404, reason: 'inspection_missing' })).toBe('inspection_missing');
    expect(rejectionReasonOf(batch, { status: 409, reason: 'inspection_locked' })).toBe('inspection_locked');
    expect(rejectionReasonOf(batch, { status: 409, reason: 'stale_question' })).toBeNull();
    expect(rejectionReasonOf(batch, { status: 500 })).toBeNull();
  });

  it('cuts a caption to what the website takes, instead of losing the photo to a refusal for good', () => {
    const long = 'x'.repeat(CAPTION_MAX_LENGTH + 40);
    const entry = photoUploadEntry({ inspectionId: 1, questionId: 2, caption: long, file: { uri: 'u', name: 'n', type: 't' } });
    expect((entry.body as Record<string, unknown>).caption).toHaveLength(CAPTION_MAX_LENGTH);
    expect(CAPTION_MAX_LENGTH).toBe(255);
  });

  it('does not keep any other refusal: a 422 is said in a toast and not stored', async () => {
    const { app } = await setup((s) => {
      s.post('/audit/write/save_answers', validationFailed({}, 'One of the answers is not valid.', 'bad_answer'), { idempotency: 'required' });
    });
    await app.outbox()!.enqueue(answersSaveEntry(12, answers(1)));
    await waitFor(async () => expect((await app.outbox()!.list({ states: ['dead'] })).length).toBe(1));
    expect(listInspectionRejections()).toEqual([]);
  });

  it('does not keep the refusal of a write that waited on a refused one, because the first refusal says it all', async () => {
    const { app } = await setup((s) => {
      s.post('/audit/write/save_answers', conflict('inspection_locked', ''), { idempotency: 'required' });
      s.post('/audit/write/complete_inspection', ok({}, TEST_META), { idempotency: 'required' });
    });
    const first = await app.outbox()!.enqueue(answersSaveEntry(12, answers(1)));
    await app.outbox()!.enqueue(completeEntry(12, { dependsOn: first }));
    await waitFor(() => expect(getInspectionRejection(12)).not.toBeNull());
    await waitFor(async () => expect((await app.outbox()!.list({ states: ['dead'] })).length).toBe(2));
    // One refusal, the first one's: the dependent Complete did not replace it.
    expect(listInspectionRejections()).toHaveLength(1);
    expect(getInspectionRejection(12)?.kind).toBe(ANSWERS_SAVE_KIND);
  });
});

describe('rejections.ts', () => {
  it('is emptied by the wipe at sign-out', async () => {
    recordInspectionRejection({ kind: ANSWERS_SAVE_KIND, inspection_id: 5, reason: 'inspection_locked', message: 'x' });
    expect(listInspectionRejections()).toHaveLength(1);
    await wipeUserData();
    expect(listInspectionRejections()).toEqual([]);
  });

  it('keeps one refusal per inspection, and the latest replaces the earlier', () => {
    recordInspectionRejection({ kind: ANSWERS_SAVE_KIND, inspection_id: 5, reason: 'inspection_locked', message: 'a' });
    recordInspectionRejection({ kind: PHOTO_UPLOAD_KIND, inspection_id: 5, reason: 'inspection_missing', message: 'b' });
    recordInspectionRejection({ kind: ANSWERS_SAVE_KIND, inspection_id: 6, reason: 'inspection_locked', message: 'c' });
    expect(getInspectionRejection(5)).toMatchObject({ kind: PHOTO_UPLOAD_KIND, message: 'b' });
    clearInspectionRejection(5);
    expect(getInspectionRejection(5)).toBeNull();
    expect(getInspectionRejection(6)).not.toBeNull();
    clearInspectionRejection(999);
  });
});

