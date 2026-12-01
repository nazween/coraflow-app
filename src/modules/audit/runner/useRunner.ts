/**
 * useRunner: everything the runner screen shows and does for one inspection (task C-APP-AUD-02), on top of the draft
 * (`draft.ts`), the outbox queue (`queue.ts`) and the questions (`questions.ts`).
 *
 * What a person sees is the draft over the server's copy: a change made on this phone is shown until the server is seen to
 * hold the same thing (`reconcileAnswers`), so a refetch under a waiting batch never makes an answer flicker back.
 *
 * Three things stop the runner taking answers: the server refused a write with `inspection_locked` (rejections.ts of the
 * core), or the Complete of this inspection is waiting in the outbox. A refusal with `inspection_missing` drops the draft and
 * closes the runner with the server's sentence. The three online-only writes (a deleted photo, a mark-up, a signature) keep
 * those two refusals the same way (`refusal.ts`).
 *
 * A yes/no question whose template gives a default and that nobody answered shows that default and is sent first, with
 * `save_answers` `mode: defaults`, as the website's runner does.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';

import { discardPicked } from '@/lib/files';
import { useMe } from '@/lib/auth';
import { requireOnline, useIsOnline } from '@/lib/net';
import { useOutbox, type OutboxEntry } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { confirm, toast } from '@/ui';

import { AUDIT_MODULE } from '../api';
import { isForbiddenError, useGoBack } from '../core/hooks';
import { INSPECTIONS_ROUTE, reportRoute } from '../core/routes';
import { auditKeys, auditNoticeKeys } from '../keys';
import { INSPECTION_COMPLETE_KIND, inspectionIdOfEntry, useBindAuditClient, type AnswerInput } from '../outbox';
import { clearInspectionRejection, getInspectionRejection, useInspectionRejection } from '../rejections';
import type { Inspection } from '../schemas';
import { accessKey, deleteInspectionPhoto } from './api';
import {
  defaultFills,
  photosAfterRemoval,
  prunePhotos,
  reconcileAnswers,
  sameAnswerAsServer,
  serverPhotoCount,
  snagIndexOf,
  toAnswerInput,
  useRunnerDraft,
  withDefaults,
  withPhotoAddress,
  withoutServerPhoto,
  type DraftAnswer,
  type DraftPhoto,
  type RunnerDraft,
} from './draft';
import {
  LIST_TYPES,
  blockFor,
  buildSteps,
  checkboxScore,
  checkboxValue,
  choiceListScore,
  choiceOf,
  isAnswered,
  listItems,
  listValue,
  type Block,
  type Evidence,
  type QuestionRow,
  type RunnerQuestion,
  type SnagItem,
  type Step,
} from './questions';
import { batchAnswersOf, photoRefusedForGood, useAnswerQueue } from './queue';
import { finalSentence, noteWriteRefusal } from './refusal';

const isWaiting = (entry: Pick<OutboxEntry, 'state'>): boolean => entry.state === 'pending' || entry.state === 'sending';

/** Why the runner takes no more answers. */
export type ReadOnly = 'locked' | 'completing';

/** What a person answered a question: the server's copy with the phone's changes over it. */
export interface EffectiveAnswer {
  value: string | null;
  score: number | null;
  flagged: boolean;
  notes: string;
}

/** A photo of a question: one the server holds, or one taken on this phone that is on its way. */
export interface RunnerPhoto {
  id: string;
  uri: string;
  /** The website's photo id. Only a photo the server holds has one: it is what deleting and annotating need. */
  photoId: number | null;
  /**
   * `failed`: the server refused the upload for good. The photo stays on screen with "Upload failed" and Retry, but it is no
   * evidence until it is sent again: the server does not have it. `finalRefusal` is a 422: Retry is not offered, because
   * the same file must not be sent again.
   */
  state: 'done' | 'uploading' | 'waiting' | 'failed';
  finalRefusal?: boolean;
}

/** The photos that count as evidence: every one whose upload was not refused for good. */
const isEvidence = (photo: Pick<RunnerPhoto, 'state'>): boolean => photo.state !== 'failed';

/** Where the answer of a question is between the phone and the server. */
export type SaveState = 'none' | 'saving' | 'saved' | 'failed';

/** The key of a step: its question's id, or "finish". */
export function stepKey(step: Step): string {
  return step.kind === 'finish' ? 'finish' : String(step.question.question.id);
}

/** The answer as it stands: the phone's change, else the server's copy. A note cleared on this phone (empty) stays empty. */
export function effectiveOf(draft: RunnerDraft, question: QuestionRow): EffectiveAnswer {
  const key = String(question.id);
  const own = draft.answers[key];
  const note = draft.notes[key];
  return {
    value: own ? own.answer_value : question.answer_value ?? null,
    score: own ? own.score : question.answer_score,
    flagged: own ? own.is_flagged : question.is_flagged,
    notes: note !== undefined ? note : (question.answer_notes ?? ''),
  };
}

function questionsOf(inspection: Inspection): Map<number, RunnerQuestion> {
  const map = new Map<number, RunnerQuestion>();
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      if (question.id !== null) map.set(question.id, { question, section });
    }
  }
  return map;
}

/** The items of a list question as they stand. */
function itemsOf(draft: RunnerDraft, question: QuestionRow): SnagItem[] {
  const value = effectiveOf(draft, question).value;
  return value ? listItems(value) : [];
}

/** Whether a question is answered. A photo and a signature question are answered by their files. */
function isQuestionAnswered(question: QuestionRow, answer: EffectiveAnswer, photos: number, signatures: number): boolean {
  if (question.type === 'photo') return photos > 0;
  if (question.type === 'signature') return signatures > 0;
  return isAnswered(question, answer.value);
}

export const COMPLETE_TITLE = 'Complete this inspection?';
export const COMPLETE_MESSAGE = 'You can review the report afterwards.';
/** Said when the Complete is queued online: the server has not answered yet. */
export const COMPLETED_MESSAGE = 'The inspection is being completed.';
export const COMPLETING_OFFLINE_MESSAGE = 'This inspection will be completed when the phone is back online.';
export const COMPLETE_FAILED_MESSAGE = "We couldn't queue the Complete. Try again.";
export const COMPLETE_UNSAVED_MESSAGE = 'Some answers are not saved. Try again first.';
export const DELETE_PHOTO_OFFLINE_MESSAGE = 'You need a connection to delete a photo that was already sent.';
export const DELETE_PHOTO_FAILED_MESSAGE = "We couldn't delete that photo. Try again.";
export const PHOTO_DELETED_MESSAGE = 'Photo deleted';
export const NO_ACCESS_MESSAGE = "You don't have access to do that.";
export const PHOTO_CHANGE_FAILED_MESSAGE = "We couldn't change the photos on this phone. Try again.";

/**
 * `fetchedAt` is when the server's copy in hand was read (the query's `dataUpdatedAt`): an answer whose batch was delivered
 * gives way to the server's copy only when that copy was read after the delivery was seen.
 */
export function useRunner(inspectionId: number, inspection: Inspection | null, fetchedAt = 0) {
  const client = useBindAuditClient();
  const router = useRouter();
  const online = useIsOnline();
  const me = useMe();
  const goBack = useGoBack(INSPECTIONS_ROUTE);
  const { entries, loaded } = useOutbox(AUDIT_MODULE);
  const { draft, setDraft, clear, ready } = useRunnerDraft(inspectionId);
  const rejection = useInspectionRejection(inspectionId);

  const questions = useMemo(() => (inspection ? questionsOf(inspection) : new Map<number, RunnerQuestion>()), [inspection]);
  const signatures = inspection?.signatures.length ?? 0;

  // The latest draft and questions for the functions that run outside a render (a timer, a chain of flushes).
  const current = useRef({ draft, questions });
  useEffect(() => {
    current.current = { draft, questions };
  });

  // ---- read-only ---------------------------------------------------------------------------------------------
  const mine = useMemo(() => entries.filter((entry) => inspectionIdOfEntry(entry) === inspectionId), [entries, inspectionId]);
  const pendingComplete = mine.some((entry) => entry.kind === INSPECTION_COMPLETE_KIND && isWaiting(entry));
  // The refusal with inspection_locked is kept, not cleared, while the runner stays open read-only: it carries the server's
  // sentence. The store is emptied at sign-out and "End shift".
  const locked = rejection?.reason === 'inspection_locked' ? rejection : null;
  const readOnly: ReadOnly | null = locked ? 'locked' : pendingComplete ? 'completing' : null;

  // ---- the queue ---------------------------------------------------------------------------------------------
  const inputFor = useCallback(
    (questionId: number): AnswerInput | null => {
      const found = current.current.questions.get(questionId);
      if (!found) return null;
      const answer = effectiveOf(current.current.draft, found.question);
      return { question_id: questionId, answer_value: answer.value, score: answer.score, is_flagged: answer.flagged ? 1 : 0, notes: answer.notes.trim() !== '' ? answer.notes : null };
    },
    [],
  );
  const serverPhotos = useCallback(
    (questionId: number, snagIndex: number | null): number => {
      const found = current.current.questions.get(questionId);
      return found ? serverPhotoCount(found.question, snagIndex) : 0;
    },
    [],
  );
  const queue = useAnswerQueue({ inspectionId, setDraft, entries, loaded, inputFor, serverPhotos, paused: readOnly !== null });
  const { batches, live, push, flush, offerDefaults, isDirty, queuedHere, deadBatches } = queue;

  // ---- the template's default answers -------------------------------------------------------------------------
  // The website's runner fills every yes/no question that has a default (`options_json.default_answer`) and was never
  // answered, and stores that batch first with `save_answers` `mode: defaults`, which never replaces an answer. The score is
  // worked out from the stored rows (AuditScoring), so the app stores them too: the default is shown as answered and is sent
  // at once, each question once per opening. It stays in the draft until the server is seen to hold it.
  const fills = useMemo(() => (ready && loaded && inspection ? defaultFills(draft, inspection) : []), [ready, loaded, inspection, draft]);
  const defaulted = useRef(new Set<number>());
  useEffect(() => {
    if (readOnly !== null || fills.length === 0) return;
    const fresh = fills.filter(({ question }) => question.id !== null && !defaulted.current.has(question.id));
    if (fresh.length === 0) return;
    for (const { question } of fresh) defaulted.current.add(question.id as number);
    setDraft((previous) => withDefaults(previous, fresh));
    // The notes are read here: the draft of this render is what the queue would read a moment later, before the defaults are in it.
    offerDefaults(fresh.map(({ question, answer }) => toAnswerInput(question.id as number, answer, draft.notes[String(question.id)] ?? question.answer_notes ?? '')));
  }, [fills, readOnly, draft.notes, setDraft, offerDefaults]);

  /** Whether a waiting batch of this inspection carries the question. */
  const carried = useCallback((questionId: number): boolean => batches.some((entry) => (batchAnswersOf(entry) ?? []).some((answer) => answer.question_id === questionId)), [batches]);

  // ---- photos -----------------------------------------------------------------------------------------------
  const photosOf = useCallback(
    (question: QuestionRow, snagIndex: number | null): RunnerPhoto[] => {
      const server: RunnerPhoto[] = question.photos
        .filter((photo) => snagIndexOf(photo.caption) === snagIndex)
        .map((photo) => ({ id: `server-${String(photo.id)}`, uri: photo.file_path, photoId: photo.id, state: 'done' as const }));
      const own = draft.photos
        .filter((photo) => photo.questionId === question.id && photo.snagIndex === snagIndex)
        .map((photo): RunnerPhoto => {
          const entry = photo.entryId === null ? undefined : live.get(photo.entryId);
          const state: RunnerPhoto['state'] = !entry ? 'done' : entry.state === 'dead' ? 'failed' : entry.state === 'sending' || online ? 'uploading' : 'waiting';
          const finalRefusal = state === 'failed' && photoRefusedForGood(entry?.lastError);
          return { id: photo.id, uri: photo.localUri, photoId: null, state, ...(finalRefusal ? { finalRefusal: true } : {}) };
        });
      return [...server, ...own];
    },
    [draft.photos, live, online],
  );

  const evidenceOf = useCallback(
    (question: QuestionRow): Evidence => {
      // A photo whose upload was refused for good is no evidence until it is sent again: the server does not have it.
      const count = (photos: RunnerPhoto[]): number => photos.filter(isEvidence).length;
      const photos = LIST_TYPES.includes(question.type)
        ? itemsOf(draft, question).reduce((sum, _item, at) => sum + count(photosOf(question, at)), 0)
        : count(photosOf(question, null));
      return { photos, notes: effectiveOf(draft, question).notes };
    },
    [draft, photosOf],
  );

  // ---- keeping the draft true to the server --------------------------------------------------------------------
  // When this opening first saw that a batch had left the outbox (it was delivered), by entry id; the batches it saw waiting;
  // and the batches whose delivery made the runner read the inspection again.
  const deliveredSeen = useRef(new Map<string, number>());
  const seenWaiting = useRef(new Set<string>());
  const askedAfter = useRef(new Set<string>());
  useEffect(() => {
    if (!ready || !loaded || !inspection) return;
    const carriedIds = new Set<number>();
    for (const entry of batches) {
      for (const answer of batchAnswersOf(entry) ?? []) carriedIds.add(answer.question_id);
    }
    // A change not in a batch yet is the newest answer of all: it is never given up for the server's copy.
    for (const key of [...Object.keys(draft.answers), ...Object.keys(draft.notes)]) {
      if (isDirty(Number(key))) carriedIds.add(Number(key));
    }
    // Where the batch that carried each kept answer is: delivered and seen by the copy in hand, or delivered only.
    const settled = new Set<number>();
    const landing = new Set<number>();
    /** Delivered answers the copy in hand was read before: by question id, the batch. */
    const unseen = new Map<string, string>();
    for (const [key, entryId] of Object.entries(draft.sent)) {
      if (live.has(entryId)) {
        seenWaiting.current.add(entryId);
        continue;
      }
      // A batch this opening just queued may not be in the screen's list yet (or went out between two lists): its answer is
      // kept until the server shows it, and never sent again.
      if (queuedHere(entryId) && !seenWaiting.current.has(entryId)) {
        landing.add(Number(key));
        continue;
      }
      const seen = deliveredSeen.current.get(entryId) ?? Date.now();
      deliveredSeen.current.set(entryId, seen);
      if (fetchedAt >= seen) {
        settled.add(Number(key));
      } else {
        landing.add(Number(key));
        unseen.set(key, entryId);
      }
    }
    const kept = reconcileAnswers(draft, inspection, carriedIds, { settled, landing });
    // A delivered answer that the copy in hand does not show and that was read before the delivery was seen: the inspection
    // is read again (once per batch, while online), and the server's copy then wins.
    let reread = false;
    for (const [key, entryId] of unseen) {
      if (!online || askedAfter.current.has(entryId)) continue;
      if (kept.draft.answers[key] === undefined && kept.draft.notes[key] === undefined) continue;
      askedAfter.current.add(entryId);
      reread = true;
    }
    if (reread) void invalidateForNotice(client, [auditKeys.inspection(inspectionId)]);
    const pruned = prunePhotos(kept.draft, inspection, (photo) => photo.entryId === null || !live.has(photo.entryId));
    for (const photo of pruned.landed) discardPicked(photo.localUri);
    const pendingEntryId = batches.at(-1)?.id ?? null;
    const next: RunnerDraft = { ...pruned.draft, pendingEntryId };
    const changed = next.answers !== draft.answers || next.notes !== draft.notes || next.photos !== draft.photos || draft.pendingEntryId !== pendingEntryId;
    if (changed) setDraft(next);
    // What no batch carries, the server lacks and was never delivered is sent now, each answer once (not after every
    // refetch), unless a batch was refused for good (then the person decides).
    if (kept.unsent.length > 0 && readOnly === null && deadBatches.length === 0) push(kept.unsent, true);
  }, [ready, loaded, inspection, fetchedAt, online, client, inspectionId, draft, batches, live, readOnly, deadBatches, isDirty, queuedHere, setDraft, push]);

  // ---- the refusals the core kept -----------------------------------------------------------------------------
  useEffect(() => {
    if (!rejection) return;
    if (rejection.reason === 'inspection_locked') {
      // From now on the route opens the report for this inspection, online or off: the answer is kept next to the inspection.
      client.setQueryData(accessKey(inspectionId), { data: { editable: false } });
      return;
    }
    // inspection_missing: the inspection is gone. The draft goes with it and the runner closes, saying the server's sentence.
    void (async () => {
      await clear();
      client.removeQueries({ queryKey: auditKeys.inspection(inspectionId) });
      clearInspectionRejection(inspectionId);
      toast({ message: rejection.message, tone: 'danger' });
      void invalidateForNotice(client, auditNoticeKeys({ module: AUDIT_MODULE, entity: 'inspection', id: inspectionId, action: 'deleted', version: 0 }));
      goBack();
    })();
  }, [rejection, clear, client, inspectionId, goBack]);

  // A kept lock belongs to this opening: when the runner goes, the refusal is forgotten. The answer kept next to the
  // inspection (editable: false) is what makes every later open show the report.
  useEffect(
    () => () => {
      if (getInspectionRejection(inspectionId)?.reason === 'inspection_locked') clearInspectionRejection(inspectionId);
    },
    [inspectionId],
  );

  // ---- writing answers ----------------------------------------------------------------------------------------
  /** Puts an answer and/or a note on a question, or takes it off the draft (`null`). The whole answer is sent, never a field. */
  const write = useCallback(
    (question: QuestionRow, next: { answer?: DraftAnswer | null; notes?: string | null }): void => {
      const key = String(question.id);
      const answer = next.answer;
      // Choosing what the server already holds, on a question this phone holds no note for and no batch carries, is no change.
      const unchanged = answer !== undefined && answer !== null && sameAnswerAsServer(answer, question) && current.current.draft.notes[key] === undefined && next.notes === undefined && !carried(question.id ?? 0);
      setDraft((previous) => {
        const answers = { ...previous.answers };
        const notes = { ...previous.notes };
        if (answer === null || unchanged) delete answers[key];
        else if (answer) answers[key] = answer;
        if (next.notes === null) delete notes[key];
        else if (next.notes !== undefined) notes[key] = next.notes;
        if (answers[key] === previous.answers[key] && notes[key] === previous.notes[key]) return previous;
        // A new change is carried by no batch yet: the batch that carried the old one says nothing about it.
        const sent = { ...previous.sent };
        delete sent[key];
        return { ...previous, answers, notes, sent };
      });
      if (!unchanged) push([question.id ?? 0]);
    },
    [carried, push, setDraft],
  );

  /**
   * A tile: the option, its score and the flag. As on the website (`irAnswer`), choosing an option only ever sets the flag
   * (a flagged option, a No on an auto-fail question): a flag the person set stays until they take it off.
   */
  const setChoice = useCallback(
    (question: QuestionRow, option: string): void => {
      const { score, flagged } = choiceOf(question, option);
      const before = effectiveOf(current.current.draft, question);
      write(question, { answer: { answer_value: option, score, is_flagged: before.flagged || flagged } });
    },
    [write],
  );

  /** A text, number, date, time or slider: the value as text, no score of its own, the flag as it was. */
  const setValue = useCallback(
    (question: QuestionRow, value: string): void => {
      const before = effectiveOf(current.current.draft, question);
      write(question, { answer: { answer_value: value, score: null, is_flagged: before.flagged } });
    },
    [write],
  );

  const setChecks = useCallback(
    (question: QuestionRow, indexes: readonly number[]): void => {
      const before = effectiveOf(current.current.draft, question);
      write(question, { answer: { answer_value: checkboxValue(indexes), score: checkboxScore(question, indexes), is_flagged: before.flagged } });
    },
    [write],
  );

  /**
   * The items of a list question. `removed` is the item that was taken out: its photos of this phone are discarded (their
   * uploads taken back), and those of the items after it move up one item with them.
   */
  const setItems = useCallback(
    (question: QuestionRow, items: SnagItem[], removed?: number): void => {
      if (removed !== undefined && question.id !== null) {
        const { discard, shift } = photosAfterRemoval(current.current.draft.photos, question.id, removed);
        if (discard.length > 0 || shift.length > 0) {
          void (async () => {
            for (const photo of discard) await queue.removePhoto(photo);
            for (const { photo, snagIndex } of shift) await queue.movePhoto(photo, snagIndex);
          })().catch(() => toast({ message: PHOTO_CHANGE_FAILED_MESSAGE, tone: 'danger' }));
        }
      }
      const score = question.type === 'snagging_choice' ? choiceListScore(question, items) : null;
      write(question, { answer: { answer_value: listValue(items), score, is_flagged: items.some((item) => item.flagged) } });
    },
    [write, queue],
  );

  const setFlag = useCallback(
    (question: QuestionRow, flagged: boolean): void => {
      const before = effectiveOf(current.current.draft, question);
      write(question, { answer: { answer_value: before.value ?? '', score: before.score, is_flagged: flagged } });
    },
    [write],
  );

  const setNote = useCallback((question: QuestionRow, notes: string): void => write(question, { notes }), [write]);

  // ---- the walk -----------------------------------------------------------------------------------------------
  const valueOf = useCallback(
    (questionId: number): string | null => {
      const found = questions.get(questionId);
      return found ? effectiveOf(draft, found.question).value : null;
    },
    [questions, draft],
  );
  const { steps, total } = useMemo(() => (inspection ? buildSteps(inspection, valueOf) : { steps: [], total: 0 }), [inspection, valueOf]);

  // Where the person is: by the step's key, so a question that appears or leaves (the template's logic) never moves them.
  const [position, setPosition] = useState<{ key: string | null; index: number }>({ key: null, index: 0 });
  const found = position.key === null ? -1 : steps.findIndex((step) => stepKey(step) === position.key);
  const index = found >= 0 ? found : Math.min(position.index, Math.max(steps.length - 1, 0));
  const step: Step | null = steps[index] ?? null;
  const at = useRef({ index, steps });
  useEffect(() => {
    at.current = { index, steps };
  });

  const goTo = useCallback(
    (target: Step): void => {
      const targetIndex = steps.findIndex((item) => stepKey(item) === stepKey(target));
      if (targetIndex >= 0) setPosition({ key: stepKey(target), index: targetIndex });
    },
    [steps],
  );

  /** Whether a step is a question that is answered (a header, a note and the finish are not). */
  const isAnswered = useCallback(
    (target: Step): boolean => {
      if (target.kind !== 'question') return false;
      const { question } = target.question;
      return isQuestionAnswered(question, effectiveOf(draft, question), evidenceOf(question).photos, signatures);
    },
    [draft, evidenceOf, signatures],
  );

  /** Why Next stops at a step, or null to go on. */
  const blockAt = useCallback(
    (target: Step): Block | null => {
      if (target.kind !== 'question') return null;
      const { question } = target.question;
      if (!isAnswered(target)) return question.required ? 'required' : null;
      if (question.type === 'photo' || question.type === 'signature') return null;
      return blockFor(question, { answer_value: effectiveOf(draft, question).value }, evidenceOf(question));
    },
    [isAnswered, draft, evidenceOf],
  );

  const missingRequired = useMemo(
    () => steps.filter((target): target is Extract<Step, { kind: 'question' }> => blockAt(target) === 'required'),
    [steps, blockAt],
  );

  /** Next: stops at an unanswered required question or at an answer without its evidence; otherwise sends what changed and moves. */
  const next = useCallback((): Block | null => {
    const target = at.current.steps[at.current.index];
    if (!target) return null;
    const block = blockAt(target);
    if (block) return block;
    // A flush that fails (no outbox, a storage error) is not left as an unhandled rejection: the answers stay in the draft.
    void flush().catch(() => undefined);
    const after = at.current.steps[at.current.index + 1];
    if (after) goTo(after);
    return null;
  }, [blockAt, flush, goTo]);

  const previous = useCallback((): void => {
    const before = at.current.steps[at.current.index - 1];
    if (before) goTo(before);
  }, [goTo]);

  // A Complete is being asked for or queued: a second tap meanwhile is ignored, so the queue never holds two.
  const completing = useRef(false);
  const complete = useCallback(async (): Promise<void> => {
    if (completing.current) return;
    const first = missingRequired[0];
    if (first) {
      toast({ message: `Answer ${String(missingRequired.length)} required ${missingRequired.length === 1 ? 'question' : 'questions'} first.`, tone: 'info' });
      goTo(first);
      return;
    }
    // Never complete while answers are refused for good, as on the website: the Complete would score the inspection without
    // them and lock it. The person sends them again first ("Try again" on the banner).
    if (queue.deadBatches.length > 0) {
      toast({ message: COMPLETE_UNSAVED_MESSAGE, tone: 'info' });
      return;
    }
    completing.current = true;
    try {
      const yes = await confirm({ title: COMPLETE_TITLE, message: COMPLETE_MESSAGE, confirmLabel: 'Complete' });
      if (!yes) return;
      try {
        await queue.complete();
      } catch {
        toast({ message: COMPLETE_FAILED_MESSAGE, tone: 'danger' });
        return;
      }
    } finally {
      completing.current = false;
    }
    toast({ message: online ? COMPLETED_MESSAGE : COMPLETING_OFFLINE_MESSAGE, tone: 'success' });
    // The runner does not stay under the report: Back from the report never reopens an inspection that is being completed.
    router.replace(reportRoute(inspectionId) as never);
  }, [missingRequired, goTo, queue, online, router, inspectionId]);

  /** Where the answer of a question is: still on the phone ("saving"), refused ("failed"), or on the server ("saved"). */
  const saveStateOf = useCallback(
    (question: QuestionRow): SaveState => {
      if (queue.isDirty(question.id ?? 0) || carried(question.id ?? 0)) return 'saving';
      if (queue.deadBatches.length > 0 && draft.answers[String(question.id)] !== undefined) return 'failed';
      return 'saved';
    },
    [queue, carried, draft.answers],
  );

  // ---- what the header counts ------------------------------------------------------------------------------------
  const tally = useMemo(() => {
    let answered = 0;
    let failed = 0;
    let notApplicable = 0;
    for (const target of steps) {
      if (target.kind !== 'question' || !isAnswered(target)) continue;
      const answer = effectiveOf(draft, target.question.question);
      answered += 1;
      if (answer.flagged || answer.value === 'No') failed += 1;
      else if (answer.value === 'N/A') notApplicable += 1;
    }
    return { answered, failed, notApplicable, passed: answered - failed - notApplicable };
  }, [steps, draft, isAnswered]);

  /** Asks again for this inspection after an online-only write (a deleted photo, an annotation, a signature). */
  const refresh = useCallback((): void => {
    void invalidateForNotice(client, [auditKeys.inspection(inspectionId)]);
  }, [client, inspectionId]);

  const draftPhoto = useCallback((photo: RunnerPhoto): DraftPhoto | undefined => draft.photos.find((item) => item.id === photo.id), [draft.photos]);

  /**
   * Deletes a photo of the question (acceptance 5). A photo the server holds is deleted online only (`delete_inspection_photo`)
   * and disappears from the screen at once; when the server refuses, it is put back. A photo still on this phone only has its
   * upload taken back. Answers true when the photo is gone.
   */
  const deletePhoto = useCallback(
    async (photo: RunnerPhoto): Promise<boolean> => {
      if (photo.photoId === null) {
        const own = draftPhoto(photo);
        if (own) await queue.removePhoto(own);
        return true;
      }
      let allowed = false;
      requireOnline(
        () => {
          allowed = true;
        },
        { toast, message: DELETE_PHOTO_OFFLINE_MESSAGE },
      );
      if (!allowed || !inspection) return false;
      const key = auditKeys.inspection(inspectionId);
      const previous = client.getQueryData(key);
      if (previous) client.setQueryData(key, { ...(previous as object), data: withoutServerPhoto(inspection, photo.photoId) });
      try {
        await deleteInspectionPhoto(photo.photoId);
      } catch (error) {
        if (previous) client.setQueryData(key, previous);
        // A refusal of the inspection itself (locked, or gone) is kept as the outbox path keeps it: the runner's banner, or its
        // closing, says the server's sentence. A 409 or a 404 is final: its sentence is shown as it is, never as "Try again".
        if (noteWriteRefusal('delete_inspection_photo', inspectionId, error)) {
          if (getInspectionRejection(inspectionId)?.reason === 'inspection_locked') refresh();
          return false;
        }
        toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : (finalSentence(error) ?? DELETE_PHOTO_FAILED_MESSAGE), tone: 'danger' });
        return false;
      }
      void invalidateForNotice(client, [key]);
      toast({ message: PHOTO_DELETED_MESSAGE, tone: 'success' });
      return true;
    },
    [draftPhoto, queue, client, inspectionId, inspection, refresh],
  );

  /** Sends a photo of this phone again after its upload was refused (a new entry: a refusal is final under its key). */
  const retryPhoto = useCallback(
    async (photo: RunnerPhoto): Promise<void> => {
      const own = draftPhoto(photo);
      if (own) await queue.retryPhoto(own);
    },
    [draftPhoto, queue],
  );

  /** The server stored a marked-up photo: the cached copy shows its new address, and is read again. */
  const markAnnotated = useCallback(
    (photoId: number, newUrl: string | null): void => {
      if (!inspection) return;
      client.setQueryData(auditKeys.inspection(inspectionId), (previous: unknown) =>
        previous ? { ...(previous as object), data: withPhotoAddress(inspection, photoId, newUrl) } : previous,
      );
      refresh();
    },
    [client, inspectionId, inspection, refresh],
  );

  return {
    inspection,
    draft,
    ready: ready && loaded,
    online,
    signerName: me?.user.name ?? '',
    readOnly,
    lockedMessage: locked?.message ?? null,
    goBack,
    refresh,
    queue,
    steps,
    total,
    index,
    step,
    goTo,
    next,
    previous,
    complete,
    missingRequired: missingRequired.length,
    tally,
    isAnswered,
    answerOf: (question: QuestionRow): EffectiveAnswer => effectiveOf(draft, question),
    saveStateOf,
    photosOf,
    draftPhoto,
    deletePhoto,
    retryPhoto,
    markAnnotated,
    evidenceOf,
    itemsOf: (question: QuestionRow): SnagItem[] => itemsOf(draft, question),
    setChoice,
    setValue,
    setChecks,
    setItems,
    setFlag,
    setNote,
    unsentAnswers: queue.deadBatches.length > 0,
  };
}

export type Runner = ReturnType<typeof useRunner>;
