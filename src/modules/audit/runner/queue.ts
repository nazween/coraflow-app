/**
 * queue.ts: how the runner's answers, photos and Complete reach the server (task C-APP-AUD-02; acceptance 4, 5 and 7).
 *
 *  Answers live in the draft. A change is sent 700 ms after typing stops and on Next, through the outbox kind `answers.save`
 *  (`save_answers`, at most 300 answers a request: `batching.ts` says what one flush sends). While a batch of the same
 *  inspection is still waiting and was never tried, it is taken back and replaced by the merged batch, so the queue never
 *  holds two waiting batches that could still be one. A batch that was already tried cannot be taken back: the change then
 *  goes in a second batch that waits for it.
 *
 *  The template's default answers (`offerDefaults`) go in a batch of their own with `save_answers` `mode: "defaults"`, which
 *  the server stores only where a question has no answer yet, as the website's runner sends them. They are sent before the
 *  person's answers, and an answer of the person takes the default's place.
 *
 *  A photo is shown at once from its local file and sent through the outbox kind `photo.upload` (multipart with
 *  `inspection_id`, `question_id` and `type inspection_photo`).
 *
 *  Complete waits for the answers and the photos: it is enqueued with `dependsOn` set to the waiting batch (or, with no
 *  batch waiting, the waiting photo) of that inspection, so the server scores what was answered, and the Complete dies with a
 *  batch that is refused. The outbox sends one entry at a time in order, so the order is the queue's.
 *
 *  The outbox itself is the truth about what is waiting; the draft remembers the id of the newest waiting batch, and for each
 *  question the batch that carried its answer (`sent`): once that batch has left the outbox it was delivered, and the answer
 *  is never sent again from the draft (draft.ts, `reconcileAnswers`).
 *
 *  Complete has one `dependsOn` (the outbox takes one): the newest waiting batch, else the newest waiting photo. The outbox
 *  sends in order, so a photo queued before that batch is sent before the Complete; but a photo refused for good does not
 *  stop the Complete (the photo stays on screen with "Upload failed").
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { PickedImage } from '@/lib/files';
import { discardPicked } from '@/lib/files';
import { requireOutbox, type OutboxEntry } from '@/lib/outbox';

import { AUDIT_MODULE } from '../api';
import {
  ANSWERS_SAVE_KIND,
  INSPECTION_COMPLETE_KIND,
  PHOTO_UPLOAD_KIND,
  answersSaveEntry,
  completeEntry,
  inspectionIdOfEntry,
  photoUploadEntry,
  type AnswerInput,
  type AnswersMode,
} from '../outbox';
import { chunk, mergeBatch, planFlush } from './batching';
import { snagCaption, type DraftPhoto, type RunnerDraft } from './draft';

/** How long after the last change an answer is sent (acceptance 4). */
export const SAVE_DELAY_MS = 700;

const isWaiting = (entry: Pick<OutboxEntry, 'state'>): boolean => entry.state === 'pending' || entry.state === 'sending';

/** The answers a waiting batch carries, or null when its body cannot be read (it is then never taken back). */
export function batchAnswersOf(entry: Pick<OutboxEntry, 'body'>): AnswerInput[] | null {
  const body = typeof entry.body === 'object' && entry.body !== null ? (entry.body as Record<string, unknown>) : null;
  const answers = body?.answers;
  if (!Array.isArray(answers)) return null;
  return answers.filter(
    (answer): answer is AnswerInput => typeof answer === 'object' && answer !== null && typeof (answer as { question_id?: unknown }).question_id === 'number',
  );
}

/**
 * A 422 refusal is final for that file (audit-files.md): do not send the same file again. `lastError` is the outbox's
 * short diagnostic (`422`, then the code), never the server's sentence.
 */
export function photoRefusedForGood(lastError: string | null | undefined): boolean {
  return typeof lastError === 'string' && /^422(?:\s|$)/.test(lastError);
}

/** Whether a waiting batch carries the template's defaults (`mode: "defaults"`) or the person's answers. */
function batchModeOf(entry: Pick<OutboxEntry, 'body'>): AnswersMode {
  const body = typeof entry.body === 'object' && entry.body !== null ? (entry.body as Record<string, unknown>) : null;
  return body?.mode === 'defaults' ? 'defaults' : 'answers';
}

export interface AnswerQueueInput {
  inspectionId: number;
  setDraft: (next: RunnerDraft | ((previous: RunnerDraft) => RunnerDraft)) => void;
  /** The entries of the module as `useOutbox('audit')` lists them (waiting and refused), and whether that list was read. */
  entries: readonly OutboxEntry[];
  loaded: boolean;
  /** The whole answer of a question as it stands now (the draft over the server), or null for a question that is gone. */
  inputFor: (questionId: number) => AnswerInput | null;
  /** How many photos the server holds for a question, or for one item of a list question. */
  serverPhotos: (questionId: number, snagIndex: number | null) => number;
  /** Nothing is sent: the inspection is locked, gone, or its Complete is waiting. */
  paused: boolean;
}

export interface AnswerQueue {
  /** Changed answers that are not in a batch yet. */
  dirtyCount: number;
  /** The answers batches of this inspection still in the outbox, oldest first. */
  batches: OutboxEntry[];
  /** The photo uploads of this inspection still in the outbox. */
  uploads: OutboxEntry[];
  /** The Complete of this inspection while it is waiting in the outbox, or null. */
  pendingComplete: OutboxEntry | null;
  deadBatches: OutboxEntry[];
  /** Every entry of this inspection in the outbox list (waiting or refused), by id. */
  live: ReadonlyMap<string, OutboxEntry>;
  /** Notes changed answers; they are sent 700 ms later. `automatic` is the screen's own check of what the server lacks: each answer once. */
  push: (questionIds: readonly number[], automatic?: boolean) => void;
  /**
   * The template's default answers of the questions nobody answered (`questions.ts`): sent now, once each, as a batch with
   * `save_answers` `mode: "defaults"`, before the person's answers. The screen puts them in the draft itself.
   */
  offerDefaults: (answers: readonly AnswerInput[]) => void;
  /** Whether an answer of the question was changed and is not in a batch yet. */
  isDirty: (questionId: number) => boolean;
  /** Whether this opening of the runner queued the batch (the screen's list of entries can still be missing it). */
  queuedHere: (entryId: string) => boolean;
  /** Sends the changed answers now (Next and Complete do). Answers the id of the newest batch, or null. */
  flush: () => Promise<string | null>;
  addPhoto: (image: PickedImage, questionId: number, snagIndex: number | null) => Promise<void>;
  removePhoto: (photo: DraftPhoto) => Promise<void>;
  /**
   * Moves a photo of this phone to another item of its list question (an item before it was removed). An upload that was
   * never tried is queued again with the new item's caption; one that is on its way keeps its item.
   */
  movePhoto: (photo: DraftPhoto, snagIndex: number) => Promise<void>;
  retryPhoto: (photo: DraftPhoto) => Promise<void>;
  /** Forgets the batches the server refused for good, so their answers are sent again. */
  retryAnswers: () => Promise<void>;
  /** Sends what is left and queues the Complete behind it. */
  complete: () => Promise<void>;
}

export function useAnswerQueue({ inspectionId, setDraft, entries, loaded, inputFor, serverPhotos, paused }: AnswerQueueInput): AnswerQueue {
  // The latest values for the functions that run outside a render (a timer, a chain of flushes).
  const latest = useRef({ setDraft, inputFor, serverPhotos, paused, loaded, entries });
  useEffect(() => {
    latest.current = { setDraft, inputFor, serverPhotos, paused, loaded, entries };
  });

  // Changed answers by question id. The token tells a change made during a flush from the one the flush took.
  const dirty = useRef(new Map<number, object>());
  /** The template's default answers (`offerDefaults`) not in a batch yet. */
  const pendingDefaults = useRef<AnswerInput[]>([]);
  const [dirtyCount, setDirtyCount] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const newest = useRef<string | null>(null);
  const photoCount = useRef(0);
  /** The answers batches this opening queued. */
  const own = useRef(new Set<string>());

  const mine = useMemo(() => entries.filter((entry) => inspectionIdOfEntry(entry) === inspectionId), [entries, inspectionId]);
  const live = useMemo(() => new Map(mine.map((entry) => [entry.id, entry])), [mine]);
  const batches = useMemo(() => mine.filter((entry) => entry.kind === ANSWERS_SAVE_KIND && isWaiting(entry)), [mine]);
  const uploads = useMemo(() => mine.filter((entry) => entry.kind === PHOTO_UPLOAD_KIND && isWaiting(entry)), [mine]);
  const complete = useMemo(() => mine.find((entry) => entry.kind === INSPECTION_COMPLETE_KIND && isWaiting(entry)) ?? null, [mine]);
  const deadBatches = useMemo(() => mine.filter((entry) => entry.kind === ANSWERS_SAVE_KIND && entry.state === 'dead'), [mine]);

  const syncCount = useCallback(() => {
    setDirtyCount(dirty.current.size);
  }, []);

  /** One flush, serialized after the one before it. */
  const runFlush = useCallback(async (): Promise<string | null> => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const { inputFor: input, paused: still, loaded: ready, setDraft: write } = latest.current;
    const taken = new Map(dirty.current);
    const defaults = pendingDefaults.current;
    if (!ready || still || (taken.size === 0 && defaults.length === 0)) return newest.current;
    const changes: AnswerInput[] = [];
    for (const id of taken.keys()) {
      const answer = input(id);
      if (answer) changes.push(answer);
    }
    // Nothing resolved (a question that left the template): do not take a waiting batch back for an empty send.
    if (changes.length === 0 && defaults.length === 0) {
      for (const id of taken.keys()) {
        if (dirty.current.get(id) === taken.get(id)) dirty.current.delete(id);
      }
      syncCount();
      return newest.current;
    }
    // Read the queue itself, not the screen's list: that list is a snapshot and can still be missing the batch this
    // flush's predecessor just enqueued. The newest waiting answers batch is taken back whatever was queued after it
    // (a photo does not wait on it). The outbox sends one entry at a time, oldest first, so the merged batch still
    // goes out after that photo. The batch is taken back only while it was never tried.
    const outbox = requireOutbox();
    const listed = await outbox.list({ module: AUDIT_MODULE });
    const waiting = listed.filter((entry) => inspectionIdOfEntry(entry) === inspectionId && entry.kind === ANSWERS_SAVE_KIND && isWaiting(entry)).at(-1) ?? null;
    const waitingAnswers = waiting ? batchAnswersOf(waiting) : null;
    const replace = waiting !== null && waitingAnswers !== null ? await outbox.cancel(waiting.id) : false;
    const plan = planFlush(
      waiting && waitingAnswers ? { id: waiting.id, answers: waitingAnswers, mode: batchModeOf(waiting), dependsOn: waiting.dependsOn } : null,
      defaults,
      changes,
      replace,
    );
    let previous: string | null = null;
    // Which batch carries each question now (a question in two batches: the later one, which holds its newer answer).
    const carriedBy = new Map<number, string>();
    if (plan) {
      for (const answers of chunk(plan.defaults)) {
        previous = await outbox.enqueue(answersSaveEntry(inspectionId, answers, { mode: 'defaults' }));
        own.current.add(previous);
        for (const answer of answers) carriedBy.set(answer.question_id, previous);
      }
      let first = true;
      for (const answers of chunk(plan.answers)) {
        previous = await outbox.enqueue(answersSaveEntry(inspectionId, answers, { dependsOn: first ? (plan.dependsOn ?? undefined) : undefined }));
        own.current.add(previous);
        for (const answer of answers) carriedBy.set(answer.question_id, previous);
        first = false;
      }
      newest.current = previous;
    }
    pendingDefaults.current = [];
    for (const id of taken.keys()) {
      if (dirty.current.get(id) === taken.get(id)) dirty.current.delete(id);
    }
    syncCount();
    if (plan) {
      write((draft) => {
        const sent = { ...draft.sent };
        // A question changed again during this flush holds a newer answer than the batch: it is not marked as carried.
        for (const [questionId, entryId] of carriedBy) {
          if (!dirty.current.has(questionId)) sent[String(questionId)] = entryId;
        }
        return { ...draft, pendingEntryId: newest.current, sent };
      });
    }
    return plan ? newest.current : null;
  }, [inspectionId, syncCount]);

  const flush = useCallback((): Promise<string | null> => {
    const job = chain.current.then(runFlush, runFlush);
    chain.current = job.catch(() => undefined);
    return job;
  }, [runFlush]);

  // Questions whose kept answer was offered once already by the screen's own check (not by a change): an answer the server
  // never shows (a question that left the template) is not sent again and again after every refetch.
  const offered = useRef(new Set<number>());

  /** The template's default answers not in a batch yet (`offerDefaults`). */
  const offerDefaults = useCallback(
    (answers: readonly AnswerInput[]): void => {
      if (answers.length === 0) return;
      // Each once: the screen's own check of what the server lacks never sends them again as the person's answers.
      for (const answer of answers) offered.current.add(answer.question_id);
      pendingDefaults.current = mergeBatch(pendingDefaults.current, answers);
      // While the runner is paused nothing is sent: they wait here until a later flush (the unmount one included).
      if (latest.current.paused) return;
      void flush().catch(() => undefined);
    },
    [flush],
  );

  const push = useCallback(
    (questionIds: readonly number[], automatic = false): void => {
      if (latest.current.paused) return;
      for (const id of questionIds) {
        if (automatic) {
          if (offered.current.has(id)) continue;
          offered.current.add(id);
        }
        dirty.current.set(id, {});
      }
      syncCount();
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void flush().catch(() => undefined);
      }, SAVE_DELAY_MS);
    },
    [flush, syncCount],
  );

  const isDirty = useCallback((questionId: number): boolean => dirty.current.has(questionId), []);
  const queuedHere = useCallback((entryId: string): boolean => own.current.has(entryId), []);

  // A change made right before the screen goes is still sent; a timer that is left never fires into a gone screen.
  useEffect(() => {
    const stop = (): void => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
    return () => {
      // Read on purpose as the screen goes, not as the effect was made.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const pending = dirty.current.size > 0 || pendingDefaults.current.length > 0;
      stop();
      if (pending) void runFlush().catch(() => undefined);
    };
  }, [runFlush]);

  // Nothing is sent for a locked or finished inspection: a waiting timer is dropped (the draft keeps the changes).
  useEffect(() => {
    if (!paused) return;
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, [paused]);

  const addPhoto = useCallback(
    async (image: PickedImage, questionId: number, snagIndex: number | null): Promise<void> => {
      // The answers changed before the photo are sent first. A change made after the photo takes the waiting batch back
      // (it was never tried): the merged batch then goes after the photo, which waits on no answer.
      await flush();
      const before = latest.current.serverPhotos(questionId, snagIndex);
      const entryId = await requireOutbox().enqueue(
        photoUploadEntry({
          inspectionId,
          questionId,
          file: { uri: image.uri, name: image.name, type: image.type },
          ...(snagIndex === null ? {} : { caption: snagCaption(snagIndex) }),
        }),
      );
      photoCount.current += 1;
      const photo: DraftPhoto = { id: `photo-${String(Date.now())}-${String(photoCount.current)}`, questionId, localUri: image.uri, entryId, snagIndex, before };
      latest.current.setDraft((draft) => ({ ...draft, photos: [...draft.photos, photo] }));
    },
    [inspectionId, flush],
  );

  const removePhoto = useCallback(
    async (photo: DraftPhoto): Promise<void> => {
      const outbox = requireOutbox();
      if (photo.entryId !== null) {
        // A photo that is on its way is left to land; what is left of it in the queue is taken back.
        const entry = latest.current.entries.find((item) => item.id === photo.entryId);
        if (entry && isWaiting(entry) && !(await outbox.cancel(photo.entryId))) {
          await outbox.flush();
          await outbox.cancel(photo.entryId);
        } else if (entry?.state === 'dead') {
          await outbox.dismiss(photo.entryId);
        }
      }
      latest.current.setDraft((draft) => ({ ...draft, photos: draft.photos.filter((item) => item.id !== photo.id) }));
      discardPicked(photo.localUri);
    },
    [],
  );

  /** A refused upload is final under its key: the photo goes again as a new entry, with a new key (audit-files.md). */
  const retryPhoto = useCallback(
    async (photo: DraftPhoto): Promise<void> => {
      const entry = photo.entryId === null ? undefined : latest.current.entries.find((item) => item.id === photo.entryId);
      // One that still waits is already on its way: a second entry would put the photo on the server twice.
      // A 422 is final for that file: sending it again is what the server asks us not to do.
      if (entry && (isWaiting(entry) || photoRefusedForGood(entry.lastError))) return;
      const outbox = requireOutbox();
      if (entry?.state === 'dead') await outbox.dismiss(photo.entryId as string);
      const entryId = await outbox.enqueue(
        photoUploadEntry({
          inspectionId,
          questionId: photo.questionId,
          file: { uri: photo.localUri, name: photo.localUri.split('/').pop() || 'photo.jpg', type: 'image/jpeg' },
          ...(photo.snagIndex === null ? {} : { caption: snagCaption(photo.snagIndex) }),
        }),
      );
      latest.current.setDraft((draft) => ({ ...draft, photos: draft.photos.map((item) => (item.id === photo.id ? { ...item, entryId } : item)) }));
    },
    [inspectionId],
  );

  /** See AnswerQueue. */
  const movePhoto = useCallback(
    async (photo: DraftPhoto, snagIndex: number): Promise<void> => {
      const outbox = requireOutbox();
      const entry = photo.entryId === null ? undefined : latest.current.entries.find((item) => item.id === photo.entryId);
      const before = latest.current.serverPhotos(photo.questionId, snagIndex);
      let entryId = photo.entryId;
      if (entry && isWaiting(entry)) {
        // Only an upload that was never tried can be taken back; one on its way lands with the caption it has.
        if (!(await outbox.cancel(entry.id))) return;
        entryId = await outbox.enqueue(
          photoUploadEntry({
            inspectionId,
            questionId: photo.questionId,
            file: { uri: photo.localUri, name: photo.localUri.split('/').pop() || 'photo.jpg', type: 'image/jpeg' },
            caption: snagCaption(snagIndex),
          }),
        );
      } else if (entry === undefined && photo.entryId !== null) {
        // Already delivered with its old caption: the server's copy shows where it is.
        return;
      }
      latest.current.setDraft((draft) => ({ ...draft, photos: draft.photos.map((item) => (item.id === photo.id ? { ...item, snagIndex, entryId, before } : item)) }));
    },
    [inspectionId],
  );

  const retryAnswers = useCallback(async (): Promise<void> => {
    const outbox = requireOutbox();
    // The person asked for the kept answers to go again: every one of them may be offered once more.
    offered.current.clear();
    const dead = latest.current.entries.filter((entry) => entry.kind === ANSWERS_SAVE_KIND && entry.state === 'dead' && inspectionIdOfEntry(entry) === inspectionId);
    if (dead.length === 0) return;
    // A refused batch leaves the outbox below, but its answers were not delivered: they are sent again, not forgotten.
    const ids = new Set(dead.map((entry) => entry.id));
    latest.current.setDraft((draft) => ({ ...draft, sent: Object.fromEntries(Object.entries(draft.sent).filter(([, entryId]) => !ids.has(entryId))) }));
    for (const entry of dead) await outbox.dismiss(entry.id);
  }, [inspectionId]);

  const completeRun = useCallback(async (): Promise<void> => {
    const outbox = requireOutbox();
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    await flush();
    const listed = await outbox.list({ module: AUDIT_MODULE });
    const waiting = listed.filter((entry) => inspectionIdOfEntry(entry) === inspectionId && isWaiting(entry));
    // The answers matter for the score, so the Complete waits for the newest waiting batch; with none, for the newest waiting photo.
    const lastBatch = waiting.filter((entry) => entry.kind === ANSWERS_SAVE_KIND).at(-1);
    const dependsOn = lastBatch?.id ?? waiting.at(-1)?.id ?? null;
    await outbox.enqueue(completeEntry(inspectionId, { dependsOn: dependsOn ?? undefined }));
  }, [flush, inspectionId]);

  return {
    dirtyCount,
    batches,
    uploads,
    pendingComplete: complete,
    deadBatches,
    live,
    push,
    offerDefaults,
    isDirty,
    queuedHere,
    flush,
    addPhoto,
    removePhoto,
    movePhoto,
    retryPhoto,
    retryAnswers,
    complete: completeRun,
  };
}
