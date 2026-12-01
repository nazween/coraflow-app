/**
 * The builder's pure state changes (acceptance 2 and 7): sections and questions added, moved, renamed, duplicated and removed; every
 * type with the values the website starts it from; responses, scores, flags and defaults; logic rules.
 */
import { RESPONSE_PRESETS, type BuilderQuestion, type BuilderState, type ResponsePreset } from '../builder/types';
import {
  addLogicRule,
  addQuestion,
  addResponse,
  addSection,
  applyPreset,
  defaultAnswer,
  duplicateQuestion,
  duplicateSection,
  emptyTemplate,
  moveQuestionBy,
  moveQuestionToSection,
  moveSection,
  moveSectionTo,
  questionAt,
  removeLogicRule,
  removeQuestion,
  removeResponse,
  removeSection,
  renameResponse,
  renameSection,
  responseFlagged,
  responseScore,
  responseTexts,
  scoringOn,
  setDefaultAnswer,
  setLogicCondition,
  setLogicEnabled,
  setQuestionType,
  setResponseScore,
  setScoring,
  setSlider,
  setTemplateFields,
  setUnit,
  toggleResponseFlag,
  triggers,
  updateLogicRule,
  updateQuestion,
  weightOf,
} from '../builder/reducer';

const preset = (label: string): ResponsePreset => {
  const found = RESPONSE_PRESETS.find((entry) => entry.label === label);
  if (found === undefined) throw new Error(`No preset ${String(label)}`);
  return found;
};

/** Three named sections with one question each, as a helper for the tests. */
function three(): BuilderState {
  let state = emptyTemplate();
  const first = state.sections[0].key;
  state = addQuestion(renameSection(state, first, 'Arrival'), first).state;
  for (const name of ['Stay', 'Departure']) {
    const added = addSection(state);
    state = addQuestion(renameSection(added.state, added.key, name), added.key).state;
  }
  return updateQuestion(state, first, state.sections[0].questions[0].key, { label: 'Door clean?' });
}

const names = (state: BuilderState) => state.sections.map((section) => section.name);
const section = (state: BuilderState, index: number) => state.sections[index];
const firstQuestion = (state: BuilderState, index: number) => state.sections[index].questions[0];

describe('sections', () => {
  it('adds a section at the end with a key of its own, and never touches the state it was given', () => {
    const before = three();
    const frozen = JSON.stringify(before);
    const { state, key } = addSection(before);
    expect(names(state)).toEqual(['Arrival', 'Stay', 'Departure', '']);
    expect(state.sections[3]).toMatchObject({ key: 'sec-new-4', id: null, repeat_enabled: false, questions: [] });
    expect(key).toBe('sec-new-4');
    expect(JSON.stringify(before)).toBe(frozen);
  });

  it('renames a section by its key', () => {
    const before = three();
    expect(names(renameSection(before, section(before, 1).key, '  The stay  '))).toEqual(['Arrival', '  The stay  ', 'Departure']);
  });

  it('moves a section up, down and to a place, and leaves the first and the last alone at the edge', () => {
    const before = three();
    const [a, b, c] = before.sections;
    const up = moveSection(before, c.key, -1);
    expect(up.sections.map((entry) => entry.key)).toEqual([a.key, c.key, b.key]);
    expect(names(up)).toEqual(['Arrival', 'Departure', 'Stay']);
    expect(moveSection(up, a.key, -1)).toBe(up);
    const end = moveSection(up, a.key, 1);
    expect(end.sections.map((entry) => entry.key)).toEqual([c.key, a.key, b.key]);
    expect(moveSection(end, b.key, 1)).toBe(end);
    expect(moveSectionTo(end, b.key, 0).sections.map((entry) => entry.key)).toEqual([b.key, c.key, a.key]);
    expect(moveSectionTo(end, b.key, 2)).toBe(end);
    expect(moveSectionTo(end, 'no-such-key', 0)).toBe(end);
  });

  it("duplicates a section with its questions, as the website's Duplicate does: new keys, no ids, ' (copy)' added", () => {
    const before = three();
    const { state, key } = duplicateSection(before, section(before, 0).key);
    expect(names(state)).toEqual(['Arrival', 'Arrival (copy)', 'Stay', 'Departure']);
    expect(names(before)).toEqual(['Arrival', 'Stay', 'Departure']);
    const copy = state.sections[1];
    expect(copy.key).toBe(key);
    expect(copy.key).not.toBe(section(before, 0).key);
    expect(copy.questions[0]).toMatchObject({ label: 'Door clean?', id: null });
    expect(copy.questions[0].key).not.toBe(section(before, 0).questions[0].key);
  });

  it('removes a section with its questions, but never the last one', () => {
    const before = three();
    const two = removeSection(before, section(before, 1).key);
    expect(names(two)).toEqual(['Arrival', 'Departure']);
    const one = removeSection(two, two.sections[1].key);
    expect(removeSection(one, one.sections[0].key)).toBe(one);
  });

  it('gives new keys that no restored draft already uses', () => {
    let state = three();
    // A draft read back from the phone keeps its keys; a later duplicate must not take one of them.
    state = { ...state, sections: [...state.sections, { key: 'sec-new-9', id: null, name: 'Restored', repeat_enabled: false, questions: [{ key: 'q-new-9', id: null, type: 'text', label: 'Old', required: false, scoring_weight: 1, auto_fail: false, logic: null, options: null }] }] };
    expect(addSection(state).key).toBe('sec-new-10');
    expect(addQuestion(state, state.sections[0].key).key).toBe('q-new-10');
  });
});

describe('the template fields', () => {
  it('changes the name, the description and the category, and nothing else', () => {
    const before = three();
    const after = setTemplateFields(before, { description: 'Every villa, every morning.' });
    expect(after).toMatchObject({ name: '', description: 'Every villa, every morning.' });
    expect(after.sections).toBe(before.sections);
    expect(before.description).toBe('');
  });
});

describe('questions', () => {
  it('adds a Yes / No / N/A question at the end of a section, and another one after a given question', () => {
    const before = three();
    const keyOf = section(before, 0).key;
    const first = addQuestion(before, keyOf);
    expect(section(first.state, 0).questions.map((question) => question.label)).toEqual(['Door clean?', '']);
    expect(first.state.sections[0].questions[1]).toMatchObject({ key: 'q-new-4', id: null, type: 'yes_no_na', required: false, scoring_weight: 1, auto_fail: false, logic: null, options: null });
    const second = addQuestion(first.state, keyOf, first.key);
    expect(second.state.sections[0].questions.map((question) => question.key)).toEqual([firstQuestion(before, 0).key, first.key, second.key]);
    expect(addQuestion(second.state, keyOf, 'no-such-question').state.sections[0].questions).toHaveLength(4);
  });

  it('edits the text, the required mark, the flag and the weight of one question, where it is', () => {
    let state = three();
    const key = section(state, 2).key;
    const question = firstQuestion(state, 2).key;
    state = updateQuestion(state, key, question, { label: 'Keys returned?', required: true, auto_fail: true, scoring_weight: 2.5 });
    expect(questionAt(state, key, question)).toMatchObject({ label: 'Keys returned?', required: true, auto_fail: true, scoring_weight: 2.5 });
    expect(weightOf(state, key, question)).toBe(2.5);
    expect(firstQuestion(state, 0).required).toBe(false);
    expect(() => questionAt(state, key, 'no-such-question')).toThrow();
  });

  it('moves a question up and down inside its section, and to a place in another section', () => {
    let state = three();
    const key = section(state, 0).key;
    const added = addQuestion(addQuestion(state, key).state, key).state;
    const [q0, q1, q2] = section(added, 0).questions;
    const up = moveQuestionBy(added, key, q2.key, -1);
    expect(section(up, 0).questions.map((question) => question.key)).toEqual([q0.key, q2.key, q1.key]);
    expect(moveQuestionBy(up, key, q0.key, -1)).toBe(up);
    expect(moveQuestionBy(up, key, q1.key, 1)).toBe(up);
    const other = section(up, 2).key;
    const moved = moveQuestionToSection(up, key, q2.key, other);
    expect(section(moved, 0).questions.map((question) => question.key)).toEqual([q0.key, q1.key]);
    expect(section(moved, 2).questions.map((question) => question.key)).toEqual([firstQuestion(up, 2).key, q2.key]);
    expect(section(moved, 2).questions[1]).toBe(up.sections[0].questions[1]);
  });

  it("duplicates a question after itself, as the website's Duplicate does", () => {
    const before = three();
    const key = section(before, 0).key;
    const { state } = duplicateQuestion(before, key, firstQuestion(before, 0).key);
    expect(section(state, 0).questions.map((question) => [question.label, question.id])).toEqual([
      ['Door clean?', null],
      ['Door clean? (copy)', null],
    ]);
    expect(section(state, 0).questions[0].key).not.toBe(section(state, 0).questions[1].key);
    expect(section(before, 0).questions).toHaveLength(1);
  });

  it('removes one question and leaves the others', () => {
    const before = three();
    const key = section(before, 0).key;
    const added = addQuestion(before, key).state;
    const after = removeQuestion(added, key, firstQuestion(before, 0).key);
    expect(section(after, 0).questions.map((question) => question.key)).toEqual([section(added, 0).questions[1].key]);
    expect(section(after, 1).questions).toHaveLength(1);
  });
});

describe('types and their values', () => {
  const start = (): [BuilderState, string, string] => {
    const state = three();
    const key = section(state, 0).key;
    return [state, key, firstQuestion(state, 0).key];
  };

  it('starts a Checkbox with two responses, scored, as the website does, and keeps responses that are already there', () => {
    const [state, key, question] = start();
    const changed = setQuestionType(state, key, question, 'checkbox');
    expect(changed.sections[0].questions[0].options).toEqual({ options: ['Option 1', 'Option 2'], scoring_enabled: true, scores: { 'Option 1': 1, 'Option 2': 0 }, colors: { 'Option 1': '#04BFAE', 'Option 2': '#E53935' }, flagged: {} });
    const kept = setQuestionType(changed, key, question, 'dropdown');
    expect(kept.sections[0].questions[0]).toMatchObject({ type: 'dropdown', options: changed.sections[0].questions[0].options });
  });

  it('starts a timed checkbox, a slider and a vacant villa inspection with the values the website gives them', () => {
    const [state, key, question] = start();
    const questionIn = (next: BuilderState) => next.sections[0].questions[0];
    expect(questionIn(setQuestionType(state, key, question, 'checkbox_timed')).options).toEqual({ options: ['Item 1', 'Item 2', 'Item 3'] });
    expect(questionIn(setQuestionType(state, key, question, 'slider')).options).toEqual({ min: 0, max: 10, step: 1 });
    expect(questionIn(setQuestionType(state, key, question, 'snagging_choice')).options).toEqual({ options: ['Yes', 'No', 'N/A'], scoring_enabled: true, scores: { Yes: 1, No: 0, 'N/A': 1 }, colors: { Yes: '#04BFAE', No: '#E53935', 'N/A': '#888' }, flagged: { No: true } });
    // A type without settings keeps what is stored, so changing back loses nothing.
    const timed = setQuestionType(state, key, question, 'checkbox_timed');
    expect(questionIn(setQuestionType(timed, key, question, 'text')).options).toEqual({ options: ['Item 1', 'Item 2', 'Item 3'] });
    expect(questionIn(setQuestionType(timed, key, question, 'number')).options).toEqual({ options: ['Item 1', 'Item 2', 'Item 3'] });
  });

  it('starts a Dropdown with the same two responses as a Checkbox', () => {
    const [state, key, question] = start();
    const questionIn = (next: BuilderState) => next.sections[0].questions[0];
    expect(questionIn(setQuestionType(state, key, question, 'dropdown')).options).toEqual({ options: ['Option 1', 'Option 2'], scoring_enabled: true, scores: { 'Option 1': 1, 'Option 2': 0 }, colors: { 'Option 1': '#04BFAE', 'Option 2': '#E53935' }, flagged: {} });
  });

  it('always starts Yes / No / N/A afresh, with No flagged, as the website does', () => {
    const [state, key, question] = start();
    const dropdown = setQuestionType(state, key, question, 'dropdown');
    const back = setQuestionType(dropdown, key, question, 'yes_no_na');
    expect(back.sections[0].questions[0].options).toEqual({ options: ['Yes', 'No', 'N/A'], scoring_enabled: true, scores: { Yes: 1, No: 0, 'N/A': 1 }, colors: { Yes: '#04BFAE', No: '#E53935', 'N/A': '#888' }, flagged: { No: true } });
  });

  it('applies a ready-made set: the type and every response with its score and flag', () => {
    const [state, key, question] = start();
    const after = applyPreset(state, key, question, preset('Good / Fair / Poor / N/A'));
    expect(after.sections[0].questions[0]).toMatchObject({ type: 'checkbox' });
    expect(after.sections[0].questions[0].options).toEqual({ options: ['Good', 'Fair', 'Poor', 'N/A'], scoring_enabled: true, scores: { Good: 1, Fair: 0.5, Poor: 0, 'N/A': 1 }, colors: { Good: '#04BFAE', Fair: '#FF9800', Poor: '#E53935', 'N/A': '#888' }, flagged: { Poor: true } });
  });

  it("changes the type of a question that has no responses yet to one that needs none, and leaves `options` empty as the website's new question has it", () => {
    const [state, key, question] = start();
    const date = setQuestionType(state, key, question, 'date');
    expect(date.sections[0].questions[0]).toMatchObject({ type: 'date', options: null });
  });
});

describe('responses', () => {
  const checkbox = (): [BuilderState, string, string, BuilderQuestion] => {
    const state = three();
    const key = state.sections[0].key;
    const question = state.sections[0].questions[0].key;
    const changed = setQuestionType(state, key, question, 'checkbox');
    return [changed, key, question, changed.sections[0].questions[0]];
  };

  it('reads the responses, their scores, their flags and the default', () => {
    const [state, key, question, before] = checkbox();
    expect(responseTexts(before)).toEqual(['Option 1', 'Option 2']);
    expect(scoringOn(before)).toBe(true);
    expect(responseScore(before, 'Option 1')).toBe(1);
    expect(responseScore(before, 'Option 2')).toBe(0);
    expect(responseScore(before, 'Option 3')).toBe(1);
    expect(responseFlagged(before, 'Option 2')).toBe(false);
    expect(defaultAnswer(before)).toBeNull();
    const flag = toggleResponseFlag(setDefaultAnswer(state, key, question, 'Option 2'), key, question, 'Option 2');
    expect(responseFlagged(questionAt(flag, key, question), 'Option 2')).toBe(true);
    expect(defaultAnswer(questionAt(flag, key, question))).toBe('Option 2');
    expect(responseFlagged(toggleResponseFlag(flag, key, question, 'Option 2').sections[0].questions[0], 'Option 2')).toBe(false);
  });

  it('adds a response with a score of 1, renames it and moves its score, flag and default with it', () => {
    const [state, key, question] = checkbox();
    const added = addResponse(state, key, question);
    const threeResponses = questionAt(added, key, question);
    expect(responseTexts(threeResponses)).toEqual(['Option 1', 'Option 2', 'Option 3']);
    expect(responseScore(threeResponses, 'Option 3')).toBe(1);
    const scored = setResponseScore(setDefaultAnswer(added, key, question, 'Option 3'), key, question, 'Option 3', 0.5);
    const renamed = questionAt(renameResponse(scored, key, question, 2, 'Sometimes'), key, question);
    expect(responseTexts(renamed)).toEqual(['Option 1', 'Option 2', 'Sometimes']);
    expect(responseScore(renamed, 'Sometimes')).toBe(0.5);
    expect(renamed.options?.scores).toEqual({ 'Option 1': 1, 'Option 2': 0, Sometimes: 0.5 });
    expect(defaultAnswer(renamed)).toBe('Sometimes');
    expect(renamed.options?.colors).toEqual({ 'Option 1': '#04BFAE', 'Option 2': '#E53935', Sometimes: '#888' });
  });

  it('removes a response and what belonged to it, so no score or default points at a response that is gone', () => {
    const [state, key, question] = checkbox();
    const used = toggleResponseFlag(setDefaultAnswer(state, key, question, 'Option 1'), key, question, 'Option 1');
    const after = questionAt(removeResponse(used, key, question, 0), key, question);
    expect(responseTexts(after)).toEqual(['Option 2']);
    expect(after.options).toEqual({ options: ['Option 2'], scoring_enabled: true, scores: { 'Option 2': 0 }, colors: { 'Option 2': '#E53935' }, flagged: {} });
    expect(defaultAnswer(after)).toBeNull();
  });

  it('switches scoring off and on without losing the scores', () => {
    const [state, key, question] = checkbox();
    const off = questionAt(setScoring(state, key, question, false), key, question);
    expect(scoringOn(off)).toBe(false);
    expect(off.options?.scores).toEqual({ 'Option 1': 1, 'Option 2': 0 });
    expect(scoringOn(questionAt(setScoring(setScoring(state, key, question, false), key, question, true), key, question))).toBe(true);
  });

  it('sets the smallest and the largest value and the step of a slider, and the unit of a number', () => {
    const [state, key, question] = checkbox();
    let slider = setQuestionType(state, key, question, 'slider');
    slider = setSlider(setSlider(slider, key, question, 'min', 5), key, question, 'step', 0.5);
    expect(slider.sections[0].questions[0].options).toEqual({ min: 5, max: 10, step: 0.5 });
    const number = setUnit(setQuestionType(three(), key, question, 'number'), key, question, '°C');
    expect(number.sections[0].questions[0].options).toEqual({ unit: '°C' });
  });
});

describe('logic', () => {
  /** A template whose first section has one saved question (id 55) and one not saved yet. */
  const withSaved = (): [BuilderState, string, string] => {
    const base = three();
    const key = base.sections[0].key;
    const saved: BuilderQuestion = { ...firstQuestion(base, 0), id: 55 };
    const second = addQuestion(base, key).state;
    const state = { ...second, sections: second.sections.map((entry, index) => (index === 0 ? { ...entry, questions: [saved, entry.questions[1]] } : entry)) };
    const target = state.sections[1].key;
    return [state, target, state.sections[1].questions[0].key];
  };

  it('offers as a trigger only a saved question of another place that takes an answer', () => {
    const [state, target, question] = withSaved();
    let withHeading = addQuestion(state, target, question).state;
    withHeading = setQuestionType(withHeading, target, section(withHeading, 1).questions[1].key, 'instruction');
    const list = triggers(withHeading, target, question);
    expect(list.map((entry) => [entry.id, entry.label])).toEqual([[55, 'Door clean?']]);
  });

  it('switches logic on with no rules and the ALL condition, and off again', () => {
    const [state, target, question] = withSaved();
    const on = questionAt(setLogicEnabled(state, target, question, true), target, question);
    expect(on.logic).toEqual({ enabled: true, condition: 'all', action: 'show', rules: [] });
    expect(questionAt(setLogicCondition(setLogicEnabled(state, target, question, true), target, question, 'any'), target, question).logic).toMatchObject({ condition: 'any' });
    expect(questionAt(setLogicEnabled(state, target, question, false), target, question).logic).toBeNull();
  });

  it('adds a rule, sets its question, its comparison and its value, and removes it', () => {
    const [state, target, question] = withSaved();
    let next = addLogicRule(setLogicEnabled(state, target, question, true), target, question);
    expect(questionAt(next, target, question).logic?.rules).toEqual([{ question_id: null, operator: 'equals', value: '' }]);
    next = updateLogicRule(next, target, question, 0, { question_id: 55, operator: 'not_equals' });
    next = updateLogicRule(next, target, question, 0, { value: 'No' });
    expect(questionAt(next, target, question).logic?.rules).toEqual([{ question_id: 55, operator: 'not_equals', value: 'No' }]);
    next = addLogicRule(next, target, question);
    expect(questionAt(next, target, question).logic?.rules).toHaveLength(2);
    expect(questionAt(removeLogicRule(next, target, question, 0), target, question).logic?.rules).toEqual([{ question_id: null, operator: 'equals', value: '' }]);
  });
});
