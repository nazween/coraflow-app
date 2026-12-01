/**
 * The draft of an inspection (task C-APP-AUD-02): what the person answered, noted and photographed on this phone and the
 * server does not hold yet, one draft per inspection, kept with `useDraft('audit:draft:' + id)` so that the phone can be
 * closed mid-inspection and nothing is lost.
 *
 *   answers   by question id: the answer as the website stores it (`answer_value` text, `score`, `is_flagged`)
 *   notes     by question id: the note of the answer. An empty note is kept: the person cleared the note the server holds.
 *   photos    taken on this phone: {id, questionId, localUri, entryId (the outbox entry uploading it), snagIndex, before}
 *   pendingEntryId   the answers batch still waiting in the outbox
 *   sent      by question id: the outbox entry (an answers batch) that carried the answer as the draft holds it now
 *
 * Two rules keep the draft and the server's copy from disagreeing:
 *
 *  - The draft is newer than the server. What a person chose on this phone is shown until the server is seen to hold the same
 *    thing (`reconcileAnswers`): an answer is forgotten only when the server's copy has the same value, the same note and the
 *    same flag, and no waiting batch carries the question. A waiting batch may carry an older value (Yes, No, Yes again).
 *  - A batch replaces the stored answer, so it always carries the whole answer (`toAnswerInput`): value, score, flag and note.
 *  - A yes/no question with a template default (`options_json.default_answer`) that nobody answered holds that default in the
 *    draft (`defaultFills`), as on the website, until the server stores it with `save_answers` `mode: defaults`.
 *
 * Photos: a photo taken on this phone is shown at once from its local file. Once its upload is done and the server's copy of
 * the question holds more photos than before, it is the server's photo and leaves the draft (`prunePhotos`).
 *
 * Nothing here holds more than ids, the answers and a path in the app's own cache. The draft is wiped at sign-out and "End
 * shift" with every draft (`useDraft`).
 */
import { useEffect, useMemo } from 'react';

import { useDraft, type DraftState } from '@/features/opskit';
import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import type { OutboxEntry } from '@/lib/outbox';

import { inspectionIdOfEntry } from '../outbox';
import type { Inspection } from '../schemas';
import { choiceOf, defaultOf, type QuestionRow } from './questions';

/** The version of the draft's shape, so a later change can read an older draft. A draft without `sent` reads as one that sent nothing. */
export const DRAFT_VERSION = 1;

export interface DraftAnswer {
  /** The answer as the website stores it: text (a JSON text for the list types). */
  answer_value: string;
  score: number | null;
  is_flagged: boolean;
}

export interface DraftPhoto {
  /** A name for the photo on this phone (the time it was taken, as text). */
  id: string;
  questionId: number;
  /** The shrunk picture in the app's cache (from pickImage). */
  localUri: string;
  /** The outbox entry that uploads it, or null when it has none. */
  entryId: string | null;
  /** For the list types: the item the photo belongs to. The website keeps it as the photo's caption ("snag_0"). */
  snagIndex: number | null;
  /** How many photos the server held for this question (this item) when the photo was taken. */
  before: number;
}

export interface RunnerDraft {
  v: typeof DRAFT_VERSION;
  /** By question id. */
  answers: Record<string, DraftAnswer>;
  /** By question id. */
  notes: Record<string, string>;
  photos: DraftPhoto[];
  /** The answers batch of this inspection still waiting in the outbox, or null. */
  pendingEntryId: string | null;
  /**
   * By question id: the answers batch that carried the answer (and note) as the draft holds it now. Once that entry has left
   * the outbox it was delivered, and the server's copy is the truth: the answer is never sent again from the draft, so an
   * answer corrected meanwhile on the website or another phone is not replaced by an older one (`reconcileAnswers`).
   */
  sent: Record<string, string>;
}

export function draftKey(inspectionId: number): string {
  return `audit:draft:${String(inspectionId)}`;
}

/** A draft with nothing in it. */
export function emptyDraft(): RunnerDraft {
  return { v: DRAFT_VERSION, answers: {}, notes: {}, photos: [], pendingEntryId: null, sent: {} };
}

const QUESTION_KEY = /^\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The draft as the runner uses it, from whatever the store gave back: a draft that is not one, or a row that is not one, is
 * left out instead of failing the screen.
 */
export function normalizeDraft(raw: unknown): RunnerDraft {
  if (!isRecord(raw)) return emptyDraft();
  const answers: Record<string, DraftAnswer> = {};
  if (isRecord(raw.answers)) {
    for (const [key, value] of Object.entries(raw.answers)) {
      if (!QUESTION_KEY.test(key) || !isRecord(value) || typeof value.answer_value !== 'string') continue;
      answers[key] = { answer_value: value.answer_value, score: typeof value.score === 'number' && Number.isFinite(value.score) ? value.score : null, is_flagged: value.is_flagged === true || value.is_flagged === 1 };
    }
  }
  const notes: Record<string, string> = {};
  if (isRecord(raw.notes)) {
    for (const [key, value] of Object.entries(raw.notes)) {
      // An empty note is kept: it is the person clearing a note the server holds.
      if (QUESTION_KEY.test(key) && typeof value === 'string') notes[key] = value;
    }
  }
  const sent: Record<string, string> = {};
  if (isRecord(raw.sent)) {
    for (const [key, value] of Object.entries(raw.sent)) {
      if (QUESTION_KEY.test(key) && typeof value === 'string' && value !== '') sent[key] = value;
    }
  }
  const photos: DraftPhoto[] = [];
  for (const item of Array.isArray(raw.photos) ? raw.photos : []) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.localUri !== 'string' || typeof item.questionId !== 'number') continue;
    photos.push({
      id: item.id,
      questionId: item.questionId,
      localUri: item.localUri,
      entryId: typeof item.entryId === 'string' ? item.entryId : null,
      snagIndex: typeof item.snagIndex === 'number' ? item.snagIndex : null,
      before: typeof item.before === 'number' ? item.before : 0,
    });
  }
  return { v: DRAFT_VERSION, answers, notes, photos, pendingEntryId: typeof raw.pendingEntryId === 'string' ? raw.pendingEntryId : null, sent };
}

/** The whole answer of a question as `save_answers` takes it. A batch replaces the stored answer, so nothing is left out. */
export function toAnswerInput(questionId: number, answer: DraftAnswer | null, notes: string): {
  question_id: number;
  answer_value: string | null;
  score: number | null;
  is_flagged: 0 | 1;
  notes: string | null;
} {
  return {
    question_id: questionId,
    answer_value: answer?.answer_value ?? null,
    score: answer?.score ?? null,
    is_flagged: answer?.is_flagged === true ? 1 : 0,
    notes: notes.trim() !== '' ? notes : null,
  };
}

/** True when the server's copy of the question holds this answer: the same value and the same flag. */
export function sameAnswerAsServer(answer: DraftAnswer, question: QuestionRow): boolean {
  return question.answer_value === answer.answer_value && question.is_flagged === answer.is_flagged;
}

/** A question and the default answer its template gives it. */
export interface DefaultFill {
  question: QuestionRow;
  answer: DraftAnswer;
}

/**
 * The questions whose default the website's runner fills in (inspection-runner.js, `loadInspection`): a yes/no question with a
 * `default_answer` that has no stored value and no answer in the draft. A question hidden by its logic counts too, as there:
 * the score is worked out from the stored rows. The answer is the option, the template's score for it (else 1 for Yes, 0 for No)
 * and its flag: the stored flag, a flagged option, or a No on an auto-fail question. A stored note or flag is kept.
 */
export function defaultFills(draft: RunnerDraft, inspection: Inspection): DefaultFill[] {
  const fills: DefaultFill[] = [];
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      const option = defaultOf(question);
      if (question.id === null || option === null || question.answer_value !== null || draft.answers[String(question.id)] !== undefined) continue;
      const choice = choiceOf(question, option);
      fills.push({ question, answer: { answer_value: option, score: choice.score, is_flagged: question.is_flagged || choice.flagged } });
    }
  }
  return fills;
}

/** The draft with the default answers, each on a question that still has none (an answer made meanwhile is kept). */
export function withDefaults(draft: RunnerDraft, fills: readonly DefaultFill[]): RunnerDraft {
  let answers: Record<string, DraftAnswer> | null = null;
  for (const { question, answer } of fills) {
    const key = String(question.id);
    if (draft.answers[key] !== undefined) continue;
    answers = answers ?? { ...draft.answers };
    answers[key] = answer;
  }
  return answers ? { ...draft, answers } : draft;
}

/**
 * Where the batch that carried a question's answer is, for `reconcileAnswers`:
 *
 *  - `settled`: it left the outbox (it was delivered) and the server's copy in hand was read after that. The server's copy is
 *    the truth: what the draft kept for the question is forgotten, never sent again.
 *  - `landing`: it left the outbox, but the copy in hand may be older than the delivery. The draft's answer is still shown,
 *    and never sent again; the screen reads the inspection again.
 */
export interface Delivery {
  settled: ReadonlySet<number>;
  landing: ReadonlySet<number>;
}

const NO_DELIVERY: Delivery = { settled: new Set(), landing: new Set() };

/**
 * What the draft keeps once the server answered. An answer or a note the server now holds is forgotten, and so is one whose
 * batch was delivered (`delivery.settled`): the server's copy wins, also when it was changed meanwhile on the website or another
 * phone. A question a waiting batch carries is kept as it is, whatever the server says. `unsent` names the questions whose
 * answer or note the server does not hold, that no waiting batch carries and that were never delivered: they have to be sent
 * (an answer that was never queued, or whose batch was refused for good).
 *
 * An empty note is the person clearing the note: it is held when the server has no note, and unsent when it has one.
 */
export function reconcileAnswers(
  draft: RunnerDraft,
  inspection: Inspection,
  carried: ReadonlySet<number>,
  delivery: Delivery = NO_DELIVERY,
): { draft: RunnerDraft; unsent: number[] } {
  const questions = new Map<number, QuestionRow>();
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      if (question.id !== null) questions.set(question.id, question);
    }
  }
  const answers: Record<string, DraftAnswer> = {};
  const notes: Record<string, string> = {};
  const unsent = new Set<number>();
  let changed = false;

  const keep = (key: string): void => {
    if (draft.answers[key] !== undefined) answers[key] = draft.answers[key];
    if (draft.notes[key] !== undefined) notes[key] = draft.notes[key];
  };

  for (const key of new Set([...Object.keys(draft.answers), ...Object.keys(draft.notes)])) {
    const id = Number(key);
    const question = questions.get(id);
    const answer = draft.answers[key];
    const note = draft.notes[key];
    if (carried.has(id)) {
      keep(key);
      continue;
    }
    // A question that is no longer in the template cannot be answered: what was kept for it goes.
    const answerHeld = question ? !answer || sameAnswerAsServer(answer, question) : true;
    const noteHeld = question ? note === undefined || note === (question.answer_notes ?? '') : true;
    if ((answerHeld && noteHeld) || delivery.settled.has(id)) {
      changed = true;
      continue;
    }
    keep(key);
    if (!delivery.landing.has(id)) unsent.add(id);
  }
  if (!changed) return { draft, unsent: [...unsent] };
  // The batch of a question the draft no longer holds is forgotten with it.
  const sent: Record<string, string> = {};
  for (const [key, entryId] of Object.entries(draft.sent)) {
    if (answers[key] !== undefined || notes[key] !== undefined) sent[key] = entryId;
  }
  return { draft: { ...draft, answers, notes, sent }, unsent: [...unsent] };
}

/**
 * What becomes of the photos of a list question taken on this phone when one of its items is removed: those of the removed
 * item are discarded, and those of the items after it move up one place (`shift`, with their new item).
 */
export function photosAfterRemoval(
  photos: readonly DraftPhoto[],
  questionId: number,
  removed: number,
): { discard: DraftPhoto[]; shift: { photo: DraftPhoto; snagIndex: number }[] } {
  const discard: DraftPhoto[] = [];
  const shift: { photo: DraftPhoto; snagIndex: number }[] = [];
  for (const photo of photos) {
    if (photo.questionId !== questionId || photo.snagIndex === null) continue;
    if (photo.snagIndex === removed) discard.push(photo);
    else if (photo.snagIndex > removed) shift.push({ photo, snagIndex: photo.snagIndex - 1 });
  }
  return { discard, shift };
}

/** The caption the website gives a photo of a snagging item: "snag_0" for the first item. */
export function snagCaption(index: number): string {
  return `snag_${String(index)}`;
}

/** The item a photo belongs to from its caption, or null for a photo of the question itself. */
export function snagIndexOf(caption: string | null): number | null {
  const match = caption === null ? null : /^snag_(\d+)$/.exec(caption);
  return match ? Number(match[1]) : null;
}

/** The key of a question, or of one item of a list question, among the server's photos. */
function photoKey(questionId: number, snagIndex: number | null): string {
  return `${String(questionId)}:${snagIndex === null ? '' : String(snagIndex)}`;
}

/**
 * Forgets the photos the server now holds. `done(photo)` says whether its upload is finished (its entry is no longer in the
 * outbox). A finished photo leaves the draft when the server's question (the item) holds more photos than when it was taken,
 * and is given back as `landed` so its local file can be removed. A photo of a question that left the template goes too.
 */
export function prunePhotos(
  draft: RunnerDraft,
  inspection: Inspection,
  done: (photo: DraftPhoto) => boolean,
): { draft: RunnerDraft; landed: DraftPhoto[] } {
  const counts = new Map<string, number>();
  const questions = new Set<number>();
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      if (question.id !== null) questions.add(question.id);
      for (const photo of question.photos) {
        const key = photoKey(question.id ?? 0, snagIndexOf(photo.caption));
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  const kept: DraftPhoto[] = [];
  const landed: DraftPhoto[] = [];
  for (const photo of draft.photos) {
    if (!questions.has(photo.questionId)) continue;
    if (done(photo) && (counts.get(photoKey(photo.questionId, photo.snagIndex)) ?? 0) > photo.before) {
      landed.push(photo);
      continue;
    }
    kept.push(photo);
  }
  if (kept.length === draft.photos.length) return { draft, landed: [] };
  return { draft: { ...draft, photos: kept }, landed };
}

/** How many photos the server holds for a question, or for one item of a list question. */
export function serverPhotoCount(question: QuestionRow, snagIndex: number | null): number {
  return question.photos.filter((photo) => snagIndexOf(photo.caption) === snagIndex).length;
}

/** The inspection without one of its stored photos (what is shown at once while the server deletes it). */
export function withoutServerPhoto(inspection: Inspection, photoId: number): Inspection {
  return {
    ...inspection,
    sections: inspection.sections.map((section) => ({
      ...section,
      questions: section.questions.map((question) => ({ ...question, photos: question.photos.filter((photo) => photo.id !== photoId) })),
    })),
  };
}

/** The inspection with the new address of a photo that was marked up. A same-named file is given a tag, so it is not shown from a cache. */
export function withPhotoAddress(inspection: Inspection, photoId: number, url: string | null): Inspection {
  if (url === null) return inspection;
  const bust = url.includes('?') ? '&' : '?';
  const address = `${url}${bust}t=${String(Date.now())}`;
  return {
    ...inspection,
    sections: inspection.sections.map((section) => ({
      ...section,
      questions: section.questions.map((question) => ({ ...question, photos: question.photos.map((photo) => (photo.id === photoId ? { ...photo, file_path: address } : photo)) })),
    })),
  };
}

/**
 * The draft of one inspection, kept on the phone. It starts empty and is replaced by what was stored once that is read
 * (`ready`); `restored` says that a saved draft was found. A stored draft that is not shaped right is cleaned
 * (`normalizeDraft`) instead of failing the screen.
 */
export function useRunnerDraft(inspectionId: number): DraftState<RunnerDraft> {
  const state = useDraft<RunnerDraft>(draftKey(inspectionId), emptyDraft());
  const draft = useMemo(() => normalizeDraft(state.draft), [state.draft]);
  const { setDraft, clear, ready, restored } = state;
  return useMemo(() => ({ draft, setDraft, clear, ready, restored }), [draft, setDraft, clear, ready, restored]);
}

/** Whether the draft holds nothing at all. */
export function isEmptyDraft(draft: RunnerDraft): boolean {
  return Object.keys(draft.answers).length === 0 && Object.keys(draft.notes).length === 0 && draft.photos.length === 0 && draft.pendingEntryId === null;
}

/**
 * Whether the draft of a finished inspection may leave the phone: the server shows it completed, the outbox was read and
 * holds nothing of it (waiting or refused). What the draft kept was then delivered, and the server's copy is the truth.
 */
export function finishedDraft(inspection: Inspection | null, inspectionId: number, entries: readonly OutboxEntry[], loaded: boolean): boolean {
  if (!inspection || !loaded || inspection.status !== 'completed') return false;
  return !entries.some((entry) => inspectionIdOfEntry(entry) === inspectionId);
}

/**
 * Forgets the draft of an inspection once it is completed and nothing of it waits in the outbox (`finishedDraft`), so the
 * answers and notes of a finished inspection do not stay on the phone until sign-out. The report calls it, only while it is
 * the screen in front (the runner opened over it for a correction keeps its own draft).
 */
export function useDropFinishedDraft(inspectionId: number, inspection: Inspection | null, entries: readonly OutboxEntry[], loaded: boolean): void {
  const { draft, clear, ready } = useRunnerDraft(inspectionId);
  const focused = useScreenFocus();
  const finished = finishedDraft(inspection, inspectionId, entries, loaded);
  const empty = isEmptyDraft(draft);
  useEffect(() => {
    if (!ready || !focused || !finished || empty) return;
    void clear().catch(() => undefined);
  }, [ready, focused, finished, empty, clear]);
}
