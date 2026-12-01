/**
 * draft.ts: the draft of an inspection. The answers, notes and photos the person put in on this phone are kept per inspection
 * with useDraft('audit:draft:' + id), so that the phone can be closed mid-inspection and nothing is lost (acceptance 4).
 * The rows are made up and the inspection is built with the core's schema, as the runner gets it from the cache.
 */
import type { Inspection } from '../../schemas';
import { parseInspection } from '../../schemas';
import type { OutboxEntry } from '@/lib/outbox';

import {
  defaultFills,
  draftKey,
  emptyDraft,
  finishedDraft,
  isEmptyDraft,
  normalizeDraft,
  photosAfterRemoval,
  prunePhotos,
  reconcileAnswers,
  sameAnswerAsServer,
  toAnswerInput,
  withDefaults,
  type DraftPhoto,
  type RunnerDraft,
} from '../draft';

function inspectionWith(secondQuestionPhotos: Record<string, unknown>[] = []): Inspection {
  const parsed = parseInspection({
    id: 7,
    template_name: 'Test template',
    sections: [
      {
        id: 10,
        name: 'Arrival',
        questions: [
          { id: 1, section_id: 10, type: 'yes_no_na', label: 'Steps clean?', answer_value: 'Yes', answer_score: '1.00', answer_notes: '', is_flagged: 0, photos: [{ id: 50, question_id: 1, file_path: 'https://portal.example.test/a.jpg', caption: null }] },
          { id: 2, section_id: 10, type: 'yes_no_na', label: 'Rail fixed?', answer_value: null, is_flagged: 0, photos: secondQuestionPhotos },
          { id: 3, section_id: 10, type: 'text', label: 'Door number?', answer_value: '12', answer_notes: '', is_flagged: 0 },
        ],
      },
    ],
  });
  if (!parsed) throw new Error('not an inspection');
  return parsed;
}

const photo = (over: Partial<DraftPhoto> = {}): DraftPhoto => ({ id: 'p1', questionId: 2, localUri: 'file:///cache/p1.jpg', entryId: 'entry-photo', snagIndex: null, before: 0, ...over });

describe('the draft as it is stored', () => {
  it('is named after the inspection', () => {
    expect(draftKey(12)).toBe('audit:draft:12');
  });

  it('starts empty', () => {
    expect(emptyDraft()).toEqual({ v: 1, answers: {}, notes: {}, photos: [], pendingEntryId: null, sent: {} });
  });

  it('reads back what was stored and drops what is not a draft', () => {
    expect(normalizeDraft(null)).toEqual(emptyDraft());
    expect(normalizeDraft('x')).toEqual(emptyDraft());
    expect(normalizeDraft({ answers: null, notes: [], photos: 'x' })).toEqual(emptyDraft());
    const stored = {
      v: 1,
      answers: { 2: { answer_value: 'No', score: 0, is_flagged: true }, 3: { answer_value: 7 }, x: { answer_value: 'No' } },
      notes: { 2: 'Wet', 3: '', 4: 5 },
      photos: [{ id: 'p1', questionId: 2, localUri: 'file:///cache/p1.jpg', entryId: null, snagIndex: null, before: 0 }, { id: 'p2', localUri: 5 }],
      pendingEntryId: 'entry-1',
      sent: { 2: 'entry-1', 3: 7, x: 'entry-2' },
    };
    expect(normalizeDraft(stored)).toEqual({
      v: 1,
      answers: { 2: { answer_value: 'No', score: 0, is_flagged: true } },
      // An empty note is kept: the person cleared the note the server holds.
      notes: { 2: 'Wet', 3: '' },
      photos: [{ id: 'p1', questionId: 2, localUri: 'file:///cache/p1.jpg', entryId: null, snagIndex: null, before: 0 }],
      pendingEntryId: 'entry-1',
      sent: { 2: 'entry-1' },
    });
  });

  it('reads a draft stored before `sent` existed as one that sent nothing', () => {
    expect(normalizeDraft({ v: 1, answers: {}, notes: {}, photos: [], pendingEntryId: null }).sent).toEqual({});
  });
});

describe('whether the server holds an answer', () => {
  const inspection = inspectionWith();
  const first = inspection.sections[0].questions[0];
  const third = inspection.sections[0].questions[2];
  if (!first || !third) throw new Error('no questions');

  it('does when its value, its note and its flag are the same', () => {
    expect(sameAnswerAsServer({ answer_value: 'Yes', score: 1, is_flagged: false }, first)).toBe(true);
    expect(sameAnswerAsServer({ answer_value: 'No', score: 0, is_flagged: false }, first)).toBe(false);
    expect(sameAnswerAsServer({ answer_value: 'Yes', score: 0, is_flagged: true }, first)).toBe(false);
    // The score the server kept is its own: it does not decide.
    expect(sameAnswerAsServer({ answer_value: 'Yes', score: 0, is_flagged: false }, first)).toBe(true);
    expect(sameAnswerAsServer({ answer_value: '12', score: null, is_flagged: false }, third)).toBe(true);
  });

  it('sends the whole answer, never one field: a batch replaces what is stored', () => {
    expect(toAnswerInput(2, { answer_value: 'No', score: 0, is_flagged: true }, 'Wet floor')).toEqual({
      question_id: 2,
      answer_value: 'No',
      score: 0,
      is_flagged: 1,
      notes: 'Wet floor',
    });
    // A note on a question that was never answered: the value stays empty, as the website stores it.
    expect(toAnswerInput(2, null, '')).toEqual({ question_id: 2, answer_value: null, score: null, is_flagged: 0, notes: null });
  });
});

describe('the template default', () => {
  it('fills an unanswered yes/no, including one hidden by its logic, and leaves a stored answer alone', () => {
    const parsed = parseInspection({
      id: 7,
      sections: [
        {
          id: 10,
          name: 'Arrival',
          questions: [
            { id: 1, type: 'yes_no_na', label: 'Steps?', answer_value: null, is_flagged: 0, auto_fail: 1, options_json: { default_answer: 'No', scores: { No: 0 }, flagged: { No: true } } },
            { id: 2, type: 'yes_no_na', label: 'Rail?', answer_value: 'Yes', is_flagged: 0, options_json: { default_answer: 'No' } },
            { id: 3, type: 'text', label: 'Door?', answer_value: null, options_json: { default_answer: 'Yes' } },
            {
              id: 4,
              type: 'yes_no_na',
              label: 'Hidden?',
              answer_value: null,
              is_flagged: 0,
              options_json: { default_answer: 'N/A' },
              logic_json: { enabled: true, condition: 'all', action: 'show', rules: [{ question_id: 1, operator: 'equals', value: 'No' }] },
            },
          ],
        },
      ],
    });
    if (!parsed) throw new Error('not an inspection');
    const fills = defaultFills(emptyDraft(), parsed);
    expect(fills.map((fill) => fill.question.id)).toEqual([1, 4]);
    expect(fills[0]?.answer).toEqual({ answer_value: 'No', score: 0, is_flagged: true });
    expect(fills[1]?.answer).toEqual({ answer_value: 'N/A', score: null, is_flagged: false });
    const next = withDefaults(emptyDraft(), fills);
    expect(defaultFills(next, parsed)).toEqual([]);
  });
});

describe('what the draft keeps once the server answered', () => {
  const inspection = inspectionWith();
  const none: ReadonlySet<number> = new Set();

  it('forgets an answer the server now holds, and keeps one it does not', () => {
    const draft: RunnerDraft = { ...emptyDraft(), answers: { 1: { answer_value: 'Yes', score: 1, is_flagged: false }, 2: { answer_value: 'No', score: 0, is_flagged: true } }, notes: { 2: 'Wet' } };
    const kept = reconcileAnswers(draft, inspection, none);
    expect(kept.draft.answers).toEqual({ 2: { answer_value: 'No', score: 0, is_flagged: true } });
    expect(kept.draft.notes).toEqual({ 2: 'Wet' });
    expect(kept.unsent).toEqual([2]);
  });

  it('keeps a note the server does not have, with the answer it belongs to, and names it to be sent', () => {
    const draft: RunnerDraft = { ...emptyDraft(), notes: { 1: 'Limescale around the tap' } };
    const kept = reconcileAnswers(draft, inspection, none);
    expect(kept.draft.notes).toEqual({ 1: 'Limescale around the tap' });
    expect(kept.unsent).toEqual([1]);
  });

  it('forgets a note the server now holds', () => {
    const draft: RunnerDraft = { ...emptyDraft(), notes: { 3: '' } };
    expect(reconcileAnswers(draft, inspection, none).draft).toEqual(emptyDraft());
  });

  it('keeps every answer a waiting batch carries, even one that looks like the server\'s copy', () => {
    // Yes, then No, then Yes again: the draft says Yes, the server says Yes, and a batch with No is still on its way.
    const draft: RunnerDraft = { ...emptyDraft(), answers: { 1: { answer_value: 'Yes', score: 1, is_flagged: false } } };
    const kept = reconcileAnswers(draft, inspection, new Set([1]));
    expect(kept.draft).toEqual(draft);
    expect(kept.unsent).toEqual([]);
  });

  it('keeps a note the person cleared until the server has none, and sends it while the server still has one', () => {
    const withNote = parseInspection({
      id: 7,
      sections: [{ id: 10, name: 'Arrival', questions: [{ id: 1, type: 'yes_no_na', label: 'Steps?', answer_value: 'Yes', answer_notes: 'Wet floor', is_flagged: 0 }] }],
    });
    if (!withNote) throw new Error('not an inspection');
    const cleared: RunnerDraft = { ...emptyDraft(), notes: { 1: '' } };
    const kept = reconcileAnswers(cleared, withNote, none);
    expect(kept.draft.notes).toEqual({ 1: '' });
    expect(kept.unsent).toEqual([1]);
    // The server took the empty note (it stores none): the draft forgets it.
    const none2 = parseInspection({ id: 7, sections: [{ id: 10, name: 'Arrival', questions: [{ id: 1, type: 'yes_no_na', label: 'Steps?', answer_value: 'Yes', answer_notes: null, is_flagged: 0 }] }] });
    if (!none2) throw new Error('not an inspection');
    expect(reconcileAnswers(cleared, none2, none).draft.notes).toEqual({});
  });

  it('forgets an answer whose batch was delivered once the copy in hand was read after it: the server\'s value wins', () => {
    // The phone sent No; the website changed it to Yes afterwards. The draft still says No.
    const draft: RunnerDraft = { ...emptyDraft(), answers: { 2: { answer_value: 'No', score: 0, is_flagged: true } }, sent: { 2: 'entry-delivered' } };
    const settled = reconcileAnswers(draft, inspection, none, { settled: new Set([2]), landing: new Set() });
    expect(settled.draft.answers).toEqual({});
    expect(settled.draft.sent).toEqual({});
    expect(settled.unsent).toEqual([]);
  });

  it('keeps an answer whose batch was delivered while the copy in hand may be older, and never names it to be sent', () => {
    const draft: RunnerDraft = { ...emptyDraft(), answers: { 2: { answer_value: 'No', score: 0, is_flagged: true } }, sent: { 2: 'entry-delivered' } };
    const landing = reconcileAnswers(draft, inspection, none, { settled: new Set(), landing: new Set([2]) });
    expect(landing.draft).toBe(draft);
    expect(landing.unsent).toEqual([]);
  });

  it('gives the same draft back when nothing changes, so a screen does not loop', () => {
    const draft: RunnerDraft = { ...emptyDraft(), answers: { 2: { answer_value: 'No', score: 0, is_flagged: true } } };
    expect(reconcileAnswers(draft, inspection, none).draft).toBe(draft);
    const empty = emptyDraft();
    expect(reconcileAnswers(empty, inspection, none).draft).toBe(empty);
  });
});

describe('photos taken on this phone', () => {
  const inspection = inspectionWith();

  it('are kept while their upload waits, and dropped once the server shows them', () => {
    const draft: RunnerDraft = { ...emptyDraft(), photos: [photo(), photo({ id: 'p2', before: 0 }), photo({ id: 'p3', questionId: 1, before: 1 })] };
    const waiting = prunePhotos(draft, inspection, () => false);
    expect(waiting.draft.photos).toHaveLength(3);
    expect(waiting.landed).toEqual([]);

    // Question 2 now has one photo on the server (it had none): the first was uploaded; the second still waits, and question 1
    // still has its one photo, so the third is kept until the server shows it too.
    const landedInspection = inspectionWith([{ id: 51, question_id: 2, file_path: 'https://portal.example.test/b.jpg', caption: null }]);
    const done = (item: DraftPhoto): boolean => item.id !== 'p2';
    const after = prunePhotos(draft, landedInspection, done);
    expect(after.draft.photos.map((item) => item.id)).toEqual(['p2', 'p3']);
    expect(after.landed.map((item) => item.id)).toEqual(['p1']);
  });

  it('count only the photos of the snagging item a photo belongs to (the website keeps the item in the caption)', () => {
    const rows = [{ id: 61, question_id: 2, file_path: 'https://portal.example.test/c.jpg', caption: 'snag_0' }];
    const draft: RunnerDraft = { ...emptyDraft(), photos: [photo({ snagIndex: 0, before: 0 }), photo({ snagIndex: 1, before: 0 })] };
    const after = prunePhotos(draft, inspectionWith(rows), () => true);
    // Item 0 has its photo on the server now; item 1 does not.
    expect(after.draft.photos.map((item) => item.snagIndex)).toEqual([1]);
  });

  it('drop a photo whose question is gone from the template', () => {
    const draft: RunnerDraft = { ...emptyDraft(), photos: [photo({ questionId: 99 })] };
    expect(prunePhotos(draft, inspection, () => true).draft.photos).toEqual([]);
  });
});

describe('the photos of a removed list item', () => {
  it('discards those of the removed item and moves those after it up one item', () => {
    const photos = [
      photo({ id: 'a', snagIndex: 0 }),
      photo({ id: 'b', snagIndex: 1 }),
      photo({ id: 'c', snagIndex: 2 }),
      photo({ id: 'd', snagIndex: 2 }),
      photo({ id: 'e', questionId: 3, snagIndex: 2 }),
      photo({ id: 'f', snagIndex: null }),
    ];
    const { discard, shift } = photosAfterRemoval(photos, 2, 1);
    expect(discard.map((item) => item.id)).toEqual(['b']);
    expect(shift.map(({ photo: item, snagIndex }) => [item.id, snagIndex])).toEqual([
      ['c', 1],
      ['d', 1],
    ]);
  });

  it('touches nothing of the items before the removed one', () => {
    const { discard, shift } = photosAfterRemoval([photo({ id: 'a', snagIndex: 0 })], 2, 2);
    expect(discard).toEqual([]);
    expect(shift).toEqual([]);
  });
});

describe('the draft of a finished inspection', () => {
  const completed = { ...inspectionWith(), status: 'completed' as const };
  const entry = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({ id: 'e1', module: 'audit', kind: 'answers.save', body: { inspection_id: 7, answers: [] }, state: 'pending', ...over }) as unknown as OutboxEntry;

  it('leaves the phone once the server shows it completed and nothing of it is in the outbox', () => {
    expect(finishedDraft(completed, 7, [], true)).toBe(true);
    // Still in progress, the outbox not read yet, or something of it still there (waiting or refused): it stays.
    expect(finishedDraft(inspectionWith(), 7, [], true)).toBe(false);
    expect(finishedDraft(completed, 7, [], false)).toBe(false);
    expect(finishedDraft(completed, 7, [entry()], true)).toBe(false);
    expect(finishedDraft(completed, 7, [entry({ state: 'dead' })], true)).toBe(false);
    expect(finishedDraft(null, 7, [], true)).toBe(false);
  });

  it('is empty when it holds nothing', () => {
    expect(isEmptyDraft(emptyDraft())).toBe(true);
    expect(isEmptyDraft({ ...emptyDraft(), notes: { 1: '' } })).toBe(false);
  });
});
