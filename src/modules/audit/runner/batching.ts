/**
 * The rules of the answer batches of the runner (task C-APP-AUD-02; acceptance 4). Pure: nothing here touches the outbox.
 *
 * The runner keeps its answers in a draft and sends them through the outbox kind `answers.save` (`save_answers`, at most 300
 * answers a request) 700 ms after typing stops and on Next. While a batch of the same inspection is still waiting it is
 * replaced by the merged one, so the queue never holds two waiting batches.
 *
 * One batch can be taken back only while the outbox never tried it (`outbox.cancel` answers false once a request went out:
 * the server may have stored it). A change made while an earlier batch is on its way, or waits for a retry, therefore goes
 * in a second batch that `dependsOn` the first, so the two can never arrive in the wrong order and the second dies with the
 * first. That is the only case in which the queue holds two. A photo queued after the batch does not stop the taking back:
 * the outbox sends its entries one at a time, oldest first, so the merged batch still goes out after that photo.
 *
 * The template's default answers (`planFlush`'s `defaults`) go in a batch of their own with `mode: "defaults"`, which the
 * server stores only where a question has no answer yet, before the batch of the person's answers.
 */
import { MAX_ANSWERS_PER_BATCH, type AnswerInput, type AnswersMode } from '../outbox';

/** The most answers one `save_answers` request takes (300, audit.md note 7). */
export const BATCH = MAX_ANSWERS_PER_BATCH;

/** A batch of answers that is still in the outbox (waiting, or on its way). */
export interface WaitingBatch {
  id: string;
  answers: readonly AnswerInput[];
  /** `defaults` for the template's default answers, else the person's answers (`answers`, also when left out). */
  mode?: AnswersMode;
  /** The entry the batch itself waits for, if it is a second batch behind one that was tried. */
  dependsOn?: string | null;
}

/** What the queue must do for one flush: take a waiting batch back, then send the two pools as requests of at most 300. */
export interface FlushPlan {
  /** The waiting batch to cancel first, or null. */
  cancel: string | null;
  /** The template's default answers to send with `mode: "defaults"`, in order. */
  defaults: AnswerInput[];
  /** The person's answers to send (mode `answers`), in order. */
  answers: AnswerInput[];
  /** The entry the first answers request waits for, or null. */
  dependsOn: string | null;
}

/** Two answers for the same question: the later one wins. Order is the order in which the questions first appeared. */
export function mergeBatch(waiting: readonly AnswerInput[], changes: readonly AnswerInput[]): AnswerInput[] {
  const merged = new Map<number, AnswerInput>();
  for (const answer of waiting) merged.set(answer.question_id, answer);
  for (const answer of changes) merged.set(answer.question_id, answer);
  return [...merged.values()];
}

/** Cuts answers into requests of at most `size` (300 by default). */
export function chunk(answers: readonly AnswerInput[], size: number = BATCH): AnswerInput[][] {
  const requests: AnswerInput[][] = [];
  for (let at = 0; at < answers.length; at += size) requests.push(answers.slice(at, at + size));
  return requests;
}

/**
 * Decides what one flush sends. `replace` is true when the waiting batch can still be taken back (the outbox has never tried
 * it): it is cancelled and its answers go with the new ones, each pool into the batch of its own kind. It is false when a
 * request went out already: the person's answers then go in a second batch that waits for the first. The template's defaults
 * are sent first, with `mode: "defaults"`. Answers null when there is nothing to do.
 */
export function planFlush(waiting: WaitingBatch | null, defaults: readonly AnswerInput[], changes: readonly AnswerInput[], replace: boolean): FlushPlan | null {
  // A waiting batch is taken back only when something is to go in its place: taking it back to put the same answers in again
  // would be no work at all.
  const taken = replace && waiting !== null && (defaults.length > 0 || changes.length > 0) ? waiting : null;
  // A batch that stays in the queue: it was tried already, or nothing new is to be sent.
  const left = waiting !== null && taken === null ? waiting : null;
  const defaultPool = taken?.mode === 'defaults' ? mergeBatch(taken.answers, defaults) : [...defaults];
  const answers = taken && taken.mode !== 'defaults' ? mergeBatch(taken.answers, changes) : [...changes];
  // An answer of the person takes the default's place: the server stores a default only where there is no answer yet.
  const answered = new Set(answers.map((answer) => answer.question_id));
  const kept = defaultPool.filter((answer) => !answered.has(answer.question_id));
  if (kept.length === 0 && answers.length === 0) return null;
  // The merged batch waits for what the batch it replaces waited for; a second batch waits for the one that stays.
  return { cancel: taken?.id ?? null, defaults: kept, answers, dependsOn: left?.id ?? taken?.dependsOn ?? null };
}
