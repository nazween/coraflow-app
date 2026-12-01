/**
 * batching.ts, the pure rules of the answer batches (acceptance 4): one answer per question in a batch, at most 300 a
 * request, and one waiting batch per inspection that is replaced by the merged one.
 */
import type { AnswerInput } from '../../outbox';
import { BATCH, chunk, mergeBatch, planFlush, type WaitingBatch } from '../batching';

const a = (question_id: number, answer_value: string, score: number | null = null): AnswerInput => ({ question_id, answer_value, score });
const many = (count: number): AnswerInput[] => Array.from({ length: count }, (_, i) => a(i + 1, 'Yes', 1));

describe('mergeBatch', () => {
  it('keeps the last answer of a question and the order in which the questions first appeared', () => {
    const merged = mergeBatch([a(3, 'No', 0), a(1, 'Yes', 1), a(3, 'N/A')], [a(1, 'No', 0), a(7, 'Yes', 1)]);
    expect(merged).toEqual([a(3, 'N/A'), a(1, 'No', 0), a(7, 'Yes', 1)]);
  });

  it('gives the waiting answers when nothing changed, and the changes when nothing waited', () => {
    expect(mergeBatch([a(1, 'Yes', 1)], [])).toEqual([a(1, 'Yes', 1)]);
    expect(mergeBatch([], [a(2, 'No', 0)])).toEqual([a(2, 'No', 0)]);
    expect(mergeBatch([], [])).toEqual([]);
  });

  it('does not change the lists it was given', () => {
    const waiting = [a(1, 'Yes', 1)];
    const changes = [a(1, 'No', 0)];
    mergeBatch(waiting, changes);
    expect(waiting).toEqual([a(1, 'Yes', 1)]);
    expect(changes).toEqual([a(1, 'No', 0)]);
  });
});

describe('chunk', () => {
  it('cuts answers into requests of at most 300, the last one holding what is left', () => {
    expect(BATCH).toBe(300);
    const requests = chunk(many(650));
    expect(requests.map((request) => request.length)).toEqual([300, 300, 50]);
    expect(requests.flat()).toEqual(many(650));
  });

  it('gives one whole request below the limit, and none for nothing', () => {
    expect(chunk(many(300))).toHaveLength(1);
    expect(chunk([])).toEqual([]);
  });
});

describe('planFlush', () => {
  const waiting: WaitingBatch = { id: 'entry-1', answers: [a(1, 'Yes', 1), a(2, 'No', 0)] };
  const none: AnswerInput[] = [];

  it('replaces a batch that was never tried: the waiting answers and the new ones as one merged batch', () => {
    expect(planFlush(waiting, none, [a(2, 'N/A'), a(3, 'Yes', 1)], true)).toEqual({
      cancel: 'entry-1',
      defaults: [],
      answers: [a(1, 'Yes', 1), a(2, 'N/A'), a(3, 'Yes', 1)],
      dependsOn: null,
    });
  });

  it('takes a batch back whenever it was never tried, also when a photo was queued after it', () => {
    // The outbox sends one entry at a time, oldest first: the merged batch goes out after that photo on its own.
    expect(planFlush(waiting, none, [a(2, 'N/A')], true)?.cancel).toBe('entry-1');
  });

  it('queues a second batch behind one that was already tried, and makes it wait for the first', () => {
    // Once a request went out the server may have stored it, so the waiting batch cannot be taken back.
    expect(planFlush(waiting, none, [a(2, 'N/A'), a(9, 'Yes', 1)], false)).toEqual({
      cancel: null,
      defaults: [],
      answers: [a(2, 'N/A'), a(9, 'Yes', 1)],
      dependsOn: 'entry-1',
    });
  });

  it('keeps what the batch it replaces waited for: a second batch merged again still waits for the first', () => {
    const second: WaitingBatch = { id: 'entry-2', answers: [a(5, 'No', 0)], dependsOn: 'entry-1' };
    expect(planFlush(second, none, [a(6, 'Yes', 1)], true)).toEqual({
      cancel: 'entry-2',
      defaults: [],
      answers: [a(5, 'No', 0), a(6, 'Yes', 1)],
      dependsOn: 'entry-1',
    });
  });

  it('sends the changes alone when nothing waits, and nothing at all when nothing changed', () => {
    expect(planFlush(null, none, [a(4, 'Yes', 1)], false)).toEqual({ cancel: null, defaults: [], answers: [a(4, 'Yes', 1)], dependsOn: null });
    expect(planFlush(null, none, none, false)).toBeNull();
    // A waiting batch is left alone when nothing changed: taking it back to put the same answers in again would be no work at all.
    expect(planFlush(waiting, none, none, true)).toBeNull();
    expect(planFlush(waiting, none, none, false)).toBeNull();
  });

  it('keeps a merged batch whole: cutting it into requests of 300 is the job of the queue, in order', () => {
    const plan = planFlush({ id: 'entry-1', answers: many(290) }, none, Array.from({ length: 40 }, (_, i) => a(291 + i, 'No', 0)), true);
    expect(plan?.cancel).toBe('entry-1');
    expect(plan?.answers).toHaveLength(330);
    expect(chunk(plan?.answers ?? []).map((request) => request.length)).toEqual([300, 30]);
  });

  it("sends the template's defaults in a batch of their own, and an answer of the person takes the default's place", () => {
    const defaults = [a(1, 'Yes', 1), a(2, 'Yes', 1), a(7, 'N/A')];
    // Question 2 is answered by the person: only 1 and 7 go as defaults, and the person's answers follow in their own batch.
    expect(planFlush(null, defaults, [a(2, 'No', 0)], false)).toEqual({
      cancel: null,
      defaults: [a(1, 'Yes', 1), a(7, 'N/A')],
      answers: [a(2, 'No', 0)],
      dependsOn: null,
    });
    // A waiting defaults batch that was never tried is taken back and merged with the defaults offered since.
    const waitingDefaults: WaitingBatch = { id: 'entry-8', answers: [a(1, 'Yes', 1)], mode: 'defaults' };
    expect(planFlush(waitingDefaults, [a(7, 'N/A')], none, true)).toEqual({
      cancel: 'entry-8',
      defaults: [a(1, 'Yes', 1), a(7, 'N/A')],
      answers: [],
      dependsOn: null,
    });
    // One that was tried stays: the person's answers wait for it.
    expect(planFlush(waitingDefaults, none, [a(2, 'No', 0)], false)).toEqual({
      cancel: null,
      defaults: [],
      answers: [a(2, 'No', 0)],
      dependsOn: 'entry-8',
    });
  });
});
