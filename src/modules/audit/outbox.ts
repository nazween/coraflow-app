/**
 * The writes of CoraAudit that may happen offline (task C-APP-AUD-01 owns the handlers; the runner task, C-APP-AUD-02, enqueues them).
 * Everything else in the module is online only (plan wave-C.md section 5, "Offline and outbox").
 *
 *   answers.save         POST /audit/write/save_answers   {inspection_id, answers[], mode}   at most 300 answers a request
 *   photo.upload         POST /audit/upload               multipart: file, type, inspection_id, question_id, ...
 *   inspection.complete  POST /audit/write/complete_inspection   {inspection_id, notes?}
 *
 * The entry id is the Idempotency-Key, so a lost answer never makes a second batch, a second photo or a second Complete.
 *
 * What a handler does with the server's answer:
 *  - done, for each of the three kinds: that one inspection is asked again (`['audit','inspection',id]`, through `invalidateForNotice`, so
 *    a query that is on screen is read again and the others are only marked stale). What is cached then holds what the server stored:
 *    the answers of a batch with the score it kept for each, a photo with its server address and id. The runner keeps its draft over
 *    the cached copy (a change that is still waiting on the phone is newer than the server), so being read again under it is harmless.
 *  - `inspection.complete` done: more than that one query. The inspection, the lists, the dashboard and Home's summary are asked again,
 *    because the web's complete also scores the inspection and moves it from "in progress" to "completed".
 *  - refused with `inspection_locked` (409) or `inspection_missing` (404): kept in `./rejections`, keyed by the inspection, so the runner
 *    can make its draft read-only or drop it even when it mounts later. A Complete of an inspection that is gone answers the website's bare
 *    "Not found" (404, no code) and counts as `inspection_missing`. Any other refusal is said in a toast.
 *
 * The handlers know no screen: they use the query client of the last screen that bound one (`bindAuditClient`, or
 * `useBindAuditClient()` in a component). The runner binds it when it mounts. With none bound (a cold start that has not opened an audit
 * screen yet) nothing is refreshed, and the next screen that mounts reads fresh data because the cache is stale by then.
 *
 * Nothing here keeps or logs an answer, a note, a caption or a file: only ids, the kind of write and the server's own sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import type { EnqueueInput, OutboxEntry, OutboxError, OutboxFile, OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { toast } from '@/ui';

import { AUDIT_MODULE, UPLOAD_PATH, WRITE_PATH, type AuditUploadType } from './api';
import { auditKeys, auditNoticeKeys } from './keys';
import { isRejectionReason, recordInspectionRejection, getInspectionRejection, sentenceFor, type RejectionReason } from './rejections';
import { toId } from './schemas';

export const ANSWERS_SAVE_KIND = 'answers.save';
export const PHOTO_UPLOAD_KIND = 'photo.upload';
export const INSPECTION_COMPLETE_KIND = 'inspection.complete';

/** The three kinds of this module, in the order of the manifest. */
export const AUDIT_OUTBOX_KINDS = [ANSWERS_SAVE_KIND, PHOTO_UPLOAD_KIND, INSPECTION_COMPLETE_KIND] as const;

/** The most answers one `save_answers` request takes (audit.md note 7). */
export const MAX_ANSWERS_PER_BATCH = 300;

/** The most characters a photo's caption takes on the website (its upload refuses a longer one with a 422). */
export const CAPTION_MAX_LENGTH = 255;

export const GENERIC_REFUSAL = "That didn't go through. Try again.";

// ---------------------------------------------------------------------------------------------------------
// The entries the runner enqueues
// ---------------------------------------------------------------------------------------------------------

/** One answer of a batch, as `save_answers` takes it. `answer_value` is text (audit.md note 6); an object is encoded by the server. */
export interface AnswerInput {
  question_id: number;
  answer_value?: string | number | boolean | object | null;
  score?: number | null;
  is_flagged?: 0 | 1 | boolean;
  notes?: string | null;
}

/** `answers` replaces a stored answer (the default); `defaults` only fills the questions that have no answer yet. */
export type AnswersMode = 'answers' | 'defaults';

/** Splits answers into requests of at most 300. A question that appears twice keeps its last answer, as the server does. */
export function batchAnswers(answers: readonly AnswerInput[]): AnswerInput[][] {
  const last = new Map<number, AnswerInput>();
  for (const answer of answers) last.set(answer.question_id, answer);
  const unique = [...last.values()];
  const batches: AnswerInput[][] = [];
  for (let i = 0; i < unique.length; i += MAX_ANSWERS_PER_BATCH) batches.push(unique.slice(i, i + MAX_ANSWERS_PER_BATCH));
  return batches;
}

/** A batch of answers for one inspection. Pass at most 300 (see `batchAnswers`). */
export function answersSaveEntry(
  inspectionId: number,
  answers: readonly AnswerInput[],
  options: { mode?: AnswersMode; dependsOn?: string } = {},
): EnqueueInput {
  return {
    module: AUDIT_MODULE,
    kind: ANSWERS_SAVE_KIND,
    method: 'POST',
    path: `${WRITE_PATH}/save_answers`,
    body: { inspection_id: inspectionId, answers: [...answers], mode: options.mode ?? 'answers' },
    dependsOn: options.dependsOn,
  };
}

export interface PhotoUploadInput {
  inspectionId: number;
  questionId: number;
  /** The local file (a path under the app's cache, from the image picker). */
  file: { uri: string; name: string; type: string };
  /** The answer the photo belongs to, when it is already stored. */
  answerId?: number;
  caption?: string;
  /** Default `inspection_photo`. */
  type?: AuditUploadType;
  dependsOn?: string;
}

/** A photo of an inspection, as a multipart upload. The text fields travel in the entry's body, the file in `files`. */
export function photoUploadEntry(input: PhotoUploadInput): EnqueueInput {
  const files: OutboxFile[] = [{ field: 'file', uri: input.file.uri, name: input.file.name, type: input.file.type }];
  const body: Record<string, string> = {
    type: input.type ?? 'inspection_photo',
    inspection_id: String(input.inspectionId),
    question_id: String(input.questionId),
  };
  if (input.answerId !== undefined) body.answer_id = String(input.answerId);
  // The website's upload takes a caption of at most 255 characters; a longer one is cut here rather than refused for good.
  if (input.caption !== undefined && input.caption.trim() !== '') body.caption = input.caption.trim().slice(0, CAPTION_MAX_LENGTH);
  return { module: AUDIT_MODULE, kind: PHOTO_UPLOAD_KIND, method: 'POST', path: UPLOAD_PATH, body, files, dependsOn: input.dependsOn };
}

/** Completes an inspection. It reads the stored answers, so it must `dependsOn` the batches and photos still waiting. */
export function completeEntry(inspectionId: number, options: { notes?: string; dependsOn?: string } = {}): EnqueueInput {
  const body: Record<string, unknown> = { inspection_id: inspectionId };
  if (options.notes !== undefined && options.notes.trim() !== '') body.notes = options.notes.trim();
  return {
    module: AUDIT_MODULE,
    kind: INSPECTION_COMPLETE_KIND,
    method: 'POST',
    path: `${WRITE_PATH}/complete_inspection`,
    body,
    dependsOn: options.dependsOn,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The query client the handlers use
// ---------------------------------------------------------------------------------------------------------

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers refresh. Screens bind it as they mount (`useBindAuditClient`). */
export function bindAuditClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the app's query client to this module for as long as the component is mounted. Returns it. */
export function useBindAuditClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindAuditClient(client);
  }, [client]);
  return client;
}

/** Forgets the bound client. For the tests. */
export function resetAuditOutbox(): void {
  boundClient = null;
}

/** Asks again for everything that shows an inspection: the inspection, the lists, the dashboard, Home's summary. */
function refreshInspection(inspectionId: number | null): void {
  if (!boundClient) return;
  const wanted = auditNoticeKeys({ module: AUDIT_MODULE, entity: 'inspection', id: inspectionId, action: 'updated', version: 0 });
  void invalidateForNotice(boundClient, wanted);
}

/** Asks again for one inspection and nothing else (`['audit','inspection',id]`). */
function refreshOneInspection(inspectionId: number | null): void {
  if (!boundClient || inspectionId === null) return;
  void invalidateForNotice(boundClient, [auditKeys.inspection(inspectionId)]);
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

/** The inspection an entry is about: `inspection_id` of its body (a JSON body or the text fields of a multipart one). */
export function inspectionIdOfEntry(entry: Pick<OutboxEntry, 'body'>): number | null {
  const body = entry.body;
  if (typeof body !== 'object' || body === null) return null;
  return toId((body as Record<string, unknown>).inspection_id);
}

function usable(message: unknown): string | null {
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/**
 * The refusal the runner must act on, when the server's answer is one. `inspection_locked` and `inspection_missing` arrive as the
 * answer's `reason`. A Complete of an inspection that is gone gets the website's bare "Not found" (404, no code), which means the same.
 */
export function rejectionReasonOf(entry: Pick<OutboxEntry, 'kind'>, error: Pick<OutboxError, 'status' | 'reason'>): RejectionReason | null {
  if (isRejectionReason(error.reason)) return error.reason;
  if (error.status === 404 && entry.kind === INSPECTION_COMPLETE_KIND) return 'inspection_missing';
  return null;
}

/** What happens to a write the server refused for good. */
function refused(entry: OutboxEntry, error: OutboxError): void {
  const inspectionId = inspectionIdOfEntry(entry);
  const reason = rejectionReasonOf(entry, error);
  if (reason !== null && inspectionId !== null) {
    recordInspectionRejection({ kind: entry.kind, inspection_id: inspectionId, reason, message: sentenceFor(reason, error.message) });
    // The stored copy is out of date now: the runner shows the report instead, which must be the server's.
    refreshInspection(inspectionId);
    return;
  }
  // A write that waited on a refused one: the refusal it waited on has already been recorded, and the runner says so.
  if (error.code === 'dependency_failed' && inspectionId !== null && getInspectionRejection(inspectionId) !== null) return;
  toast({ message: usable(error.message) ?? GENERIC_REFUSAL, tone: 'danger' });
}

export const answersSaveHandler: OutboxHandler = {
  onDone(entry) {
    refreshOneInspection(inspectionIdOfEntry(entry));
  },
  onRejected: refused,
};

export const photoUploadHandler: OutboxHandler = {
  onDone(entry) {
    refreshOneInspection(inspectionIdOfEntry(entry));
  },
  onRejected: refused,
};

export const inspectionCompleteHandler: OutboxHandler = {
  onDone(entry) {
    // The web's Complete scores the inspection and moves it from "in progress" to "completed": everything that shows it, or counts
    // it, is stale, Home's "audits" card among them.
    refreshInspection(inspectionIdOfEntry(entry));
  },
  onRejected: refused,
};

/** The manifest's `outbox` map. */
export const auditOutbox: Record<string, OutboxHandler> = {
  [ANSWERS_SAVE_KIND]: answersSaveHandler,
  [PHOTO_UPLOAD_KIND]: photoUploadHandler,
  [INSPECTION_COMPLETE_KIND]: inspectionCompleteHandler,
};
