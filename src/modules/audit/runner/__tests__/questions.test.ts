/**
 * questions.ts: what the runner knows about the questions of an inspection. Every format here is the website's runner's
 * (public/audit/js/inspection-runner.js, audit.md note 6), read from made-up template rows.
 */
import { parseInspection } from '../../schemas';
import {
  DEFAULT_CHOICES,
  answerText,
  blockFor,
  buildSteps,
  checkedIndexes,
  checkboxScore,
  checkboxValue,
  isAnswered,
  isVisible,
  listAnswered,
  listItems,
  listValue,
  needsEvidence,
  optionScore,
  optionsOf,
  timedStamp,
  type QuestionRow,
  type SnagItem,
} from '../questions';

function question(id: number, over: Record<string, unknown> = {}): QuestionRow {
  const parsed = parseInspection({
    id: 1,
    sections: [{ id: 10, name: 'Section A', questions: [{ id, section_id: 10, type: 'yes_no_na', label: `Question ${String(id)}`, ...over }] }],
  });
  if (!parsed || !parsed.sections[0] || !parsed.sections[0].questions[0]) throw new Error('not a question');
  return parsed.sections[0].questions[0];
}

describe('options and scores', () => {
  it('gives Yes, No and N/A to a yes/no question that names no options, and the template\'s own options otherwise', () => {
    expect(optionsOf(question(1))).toEqual(DEFAULT_CHOICES);
    expect(optionsOf(question(1, { options_json: { options: ['Pass', 'Fail'] } }))).toEqual(['Pass', 'Fail']);
    // An empty object arrives as an empty list (audit.md, "The answer").
    expect(optionsOf(question(1, { options_json: [] }))).toEqual(DEFAULT_CHOICES);
  });

  it('scores Yes as 1 and No as 0 unless the template gives its own scores, and gives no score to N/A', () => {
    expect(optionScore(question(1), 'Yes')).toBe(1);
    expect(optionScore(question(1), 'No')).toBe(0);
    expect(optionScore(question(1), 'N/A')).toBeNull();
    expect(optionScore(question(1, { options_json: { scores: { No: '0.5' } } }), 'No')).toBe(0.5);
  });

  it('scores a dropdown option with the question\'s weight when the template gives no score for it', () => {
    expect(optionScore(question(1, { type: 'dropdown', scoring_weight: '2.00' }), 'Hot')).toBe(2);
    expect(optionScore(question(1, { type: 'dropdown', options_json: { scores: { Hot: 1 } } }), 'Hot')).toBe(1);
  });
});

describe('answers that need evidence', () => {
  it('are a No on an auto-fail question, or an option the template flags', () => {
    expect(needsEvidence(question(1, { auto_fail: 1 }), 'No')).toBe(true);
    expect(needsEvidence(question(1, { auto_fail: 1 }), 'Yes')).toBe(false);
    expect(needsEvidence(question(1, { options_json: { flagged: { Poor: true } } }), 'Poor')).toBe(true);
    expect(needsEvidence(question(1, { options_json: { flagged: { Poor: true } } }), 'Good')).toBe(false);
    expect(needsEvidence(question(1), 'No')).toBe(false);
    expect(needsEvidence(question(1), '')).toBe(false);
  });
});

describe('the conditional logic of a template', () => {
  const answers = (value: string | null) => () => value;
  const logic = { enabled: true, condition: 'all', action: 'show', rules: [{ question_id: 5, operator: 'equals', value: 'No' }] };

  it('shows a question whose logic is off, missing, or has no rule', () => {
    expect(isVisible(question(1), answers(null))).toBe(true);
    expect(isVisible(question(1, { logic_json: { enabled: false, rules: [{ question_id: 5 }] } }), answers(null))).toBe(true);
    expect(isVisible(question(1, { logic_json: { enabled: true, rules: [] } }), answers(null))).toBe(true);
  });

  it('applies the operators, the all/any condition and the show/hide action as the website does', () => {
    const shown = question(1, { logic_json: logic });
    expect(isVisible(shown, answers('No'))).toBe(true);
    expect(isVisible(shown, answers('Yes'))).toBe(false);
    // A rule without a question counts as met, as on the website.
    expect(isVisible(question(1, { logic_json: { ...logic, rules: [{ operator: 'equals', value: 'No' }] } }), answers(null))).toBe(true);
    const any = question(1, { logic_json: { ...logic, condition: 'any', rules: [...logic.rules, { question_id: 5, operator: 'is_empty' }] } });
    expect(isVisible(any, answers(''))).toBe(true);
    expect(isVisible(any, answers('Yes'))).toBe(false);
    const hidden = question(1, { logic_json: { ...logic, action: 'hide', rules: [{ question_id: 5, operator: 'not_empty' }] } });
    expect(isVisible(hidden, answers('Yes'))).toBe(false);
    expect(isVisible(hidden, answers(''))).toBe(true);
    expect(isVisible(question(1, { logic_json: { ...logic, rules: [{ question_id: 5, operator: 'not_equals', value: 'No' }] } }), answers('N/A'))).toBe(true);
  });
});

describe('checkbox answers', () => {
  const options = ['Cola', 'Lime', 'Water'];

  it('reads the option indexes the website stores, and its older option texts', () => {
    expect(checkedIndexes('0||2||5', options)).toEqual([0, 2]);
    expect(checkedIndexes('Cola||Water', options)).toEqual([0, 2]);
    // A stored text that is a number is an index; an older option text is matched by name.
    expect(checkedIndexes('1||Water||1', options)).toEqual([1, 2]);
    expect(checkedIndexes('', options)).toEqual([]);
    expect(checkedIndexes(null, options)).toEqual([]);
  });

  it('writes the indexes in order, joined by two bars, with nothing for none', () => {
    expect(checkboxValue([2, 0])).toBe('0||2');
    expect(checkboxValue([1])).toBe('1');
    expect(checkboxValue([])).toBe('');
  });

  it('adds the score of the ticked options', () => {
    const q = question(1, { type: 'checkbox', scoring_weight: 0.5, options_json: { options, scores: { Cola: 1 } } });
    expect(checkboxScore(q, [0, 2])).toBe(1.5);
    expect(checkboxScore(q, [])).toBe(0);
  });
});

describe('the list types (snagging, snagging with a choice, timed checks)', () => {
  it('reads the items from the JSON text the website stores, and its older object shape', () => {
    const items: SnagItem[] = [{ text: 'Tap drips', flagged: true }, { text: '', flagged: false }];
    expect(listItems(listValue(items))).toEqual(items);
    expect(listItems(JSON.stringify({ cleaned: { checked: true, timestamp: 'x' } }))).toEqual([{ text: '', flagged: false, checks: { cleaned: { checked: true, timestamp: 'x' } } }]);
    expect(listItems('not json')).toEqual([]);
    expect(listItems(null)).toEqual([]);
    expect(listItems('{"text":"x"}')).toEqual([]);
  });

  it('counts a list as answered when an item says something, was chosen, or has a tick', () => {
    expect(listAnswered([{ text: '  ', flagged: false }])).toBe(false);
    expect(listAnswered([{ text: 'Tap drips', flagged: false }])).toBe(true);
    expect(listAnswered([{ text: '', flagged: false, choice: 'No' }])).toBe(true);
    expect(listAnswered([{ text: '', flagged: false, checks: { cleaned: { checked: true, timestamp: '' } } }])).toBe(true);
  });

  it('writes a timed tick as the website does: day/month/year, then the time and "hrs"', () => {
    const at = new Date(2026, 10, 22, 14, 5);
    expect(timedStamp(at)).toBe('22/11/2026 1405hrs');
  });
});

describe('what counts as answered, and what blocks Next', () => {
  it('reads a checkbox by its ticks and a list by its items, and everything else by its text', () => {
    expect(isAnswered(question(1, { type: 'checkbox', options_json: { options: ['a', 'b'] } }), '1')).toBe(true);
    expect(isAnswered(question(1, { type: 'checkbox', options_json: { options: ['a', 'b'] } }), '')).toBe(false);
    expect(isAnswered(question(1, { type: 'snagging' }), listValue([{ text: 'Crack', flagged: false }]))).toBe(true);
    expect(isAnswered(question(1), 'Yes')).toBe(true);
    expect(isAnswered(question(1), null)).toBe(false);
  });

  it('blocks Next on an unanswered required question, and on an answer that needs evidence when there is none', () => {
    expect(blockFor(question(1, { required: 1 }), null, { photos: 0, notes: '' })).toBe('required');
    expect(blockFor(question(1, { required: 1 }), { answer_value: 'Yes' }, { photos: 0, notes: '' })).toBeNull();
    expect(blockFor(question(1), null, { photos: 0, notes: '' })).toBeNull();
    const no = { answer_value: 'No' };
    expect(blockFor(question(1, { auto_fail: 1, required: 1 }), no, { photos: 0, notes: '' })).toBe('evidence');
    expect(blockFor(question(1, { auto_fail: 1, required: 1 }), no, { photos: 0, notes: 'Wet floor' })).toBeNull();
    expect(blockFor(question(1, { auto_fail: 1, required: 1 }), no, { photos: 1, notes: '' })).toBeNull();
    // A photo question is answered by its photos.
    expect(blockFor(question(1, { type: 'photo', required: 1 }), null, { photos: 0, notes: '' })).toBe('required');
    expect(blockFor(question(1, { type: 'photo', required: 1 }), null, { photos: 2, notes: '' })).toBeNull();
  });
});

describe('the steps a person walks', () => {
  const rows = [
    { id: 10, name: 'Arrival', questions: [
      { id: 1, section_id: 10, type: 'section_header', label: 'Landing' },
      { id: 2, section_id: 10, type: 'instruction', label: 'Check the steps first.' },
      { id: 3, section_id: 10, type: 'yes_no_na', label: 'Steps clean?' },
      { id: 4, section_id: 10, type: 'yes_no_na', label: 'Rail fixed?', logic_json: { enabled: true, condition: 'all', action: 'show', rules: [{ question_id: 3, operator: 'equals', value: 'No' }] } },
    ] },
    { id: 11, name: 'Door', questions: [{ id: 5, section_id: 11, type: 'text', label: 'Door number?' }] },
  ];
  const inspection = parseInspection({ id: 1, template_name: 'Test template', sections: rows });
  if (!inspection) throw new Error('not an inspection');

  it('walks every question once, in the template\'s order, with a finish step at the end', () => {
    // Question 4 is shown only when question 3 was answered No.
    const { steps, total } = buildSteps(inspection, (id) => (id === 3 ? 'No' : null));
    expect(total).toBe(3);
    expect(steps.map((step) => step.kind)).toEqual(['label', 'note', 'question', 'question', 'question', 'finish']);
    expect(steps[2]).toMatchObject({ kind: 'question', number: 1, question: { question: { id: 3 } } });
    expect(steps[3]).toMatchObject({ kind: 'question', number: 2, question: { question: { id: 4 }, section: { name: 'Arrival' } } });
    expect(steps[5]).toMatchObject({ kind: 'finish', number: 3 });
  });

  it('leaves out a question whose logic hides it, and keeps the count to the questions shown', () => {
    const { steps, total } = buildSteps(inspection, (id) => (id === 3 ? 'Yes' : null));
    expect(total).toBe(2);
    expect(steps.filter((step) => step.kind === 'question').map((step) => (step as { question: { question: { id: number } } }).question.question.id)).toEqual([3, 5]);
  });
});

describe('the text of an answer', () => {
  it('names the ticked options and sums up a list; everything else is the value as it is', () => {
    const cb = question(1, { type: 'checkbox', options_json: { options: ['Cola', 'Lime'] } });
    expect(answerText(cb, '0||1')).toBe('Cola, Lime');
    expect(answerText(question(1, { type: 'snagging' }), listValue([{ text: 'Crack', flagged: false }]))).toBe('1 item');
    expect(answerText(question(1), 'Yes')).toBe('Yes');
    expect(answerText(question(1), null)).toBe('');
  });
});
