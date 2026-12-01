/**
 * Every change the template builder makes to its state (task C-APP-AUD-04). Pure functions: each one answers a new state and leaves
 * the one it was given alone, so a screen can keep the old one for React and for the draft on the phone.
 *
 * The rules are the website's (public/audit/js/template-builder.js): the values a type starts with (lines 508-541), what a ready-made
 * set puts in a question (lines 487-506), how a response keeps its score, its flag and the default when it is renamed (lines 816-838)
 * and the shape of a logic rule (lines 1000-1041). Where the app is more careful than the website, the function says so.
 */
import {
  DEFAULT_ICON_COLOR,
  LOGIC_OPERATORS,
  RESPONSE_PRESETS,
  sectionStandIn,
  typeDefOf,
  type BuilderQuestion,
  type BuilderSection,
  type BuilderState,
  type LogicCondition,
  type LogicOperator,
  type LogicRule,
  type QuestionLogic,
  type QuestionOptions,
  type QuestionType,
  type ResponsePreset,
} from './types';

/** The start of the key of a question that is not saved yet; the number follows. */
const QUESTION_KEY_PREFIX = 'q-new-';

// ---------------------------------------------------------------------------------------------------------
// Starting points and small readers
// ---------------------------------------------------------------------------------------------------------

function newSection(key: string, name: string): BuilderSection {
  return { key, id: null, name, repeat_enabled: false, questions: [] };
}

/** A question as the website's Add question makes it (lines 661-665). */
function newQuestion(key: string): BuilderQuestion {
  return { key, id: null, type: 'yes_no_na', label: '', required: false, scoring_weight: 1, auto_fail: false, logic: null, options: null };
}

/** A new template as the website's builder opens one (lines 10-14 and 84): nothing yet but the first, empty section. */
export function emptyTemplate(): BuilderState {
  return { id: null, name: '', description: '', category: '', icon_color: DEFAULT_ICON_COLOR, sections: [newSection('sec-new-1', sectionStandIn(0))] };
}

/**
 * The next local key: one above the highest that any section or question has. A draft read back from the phone keeps its keys, so a
 * key is never given twice.
 */
function nextKey(state: BuilderState, prefix: 'sec' | 'q'): string {
  let highest = 0;
  const pattern = new RegExp(`^${prefix}-new-(\\d+)$`);
  const note = (key: string) => {
    const found = pattern.exec(key);
    if (found !== null) highest = Math.max(highest, Number(found[1]));
  };
  for (const section of state.sections) {
    note(section.key);
    for (const question of section.questions) note(question.key);
  }
  return `${prefix}-new-${String(highest + 1)}`;
}

/** The section with that key, or null. */
export function sectionAt(state: BuilderState, sectionKey: string): BuilderSection | null {
  return state.sections.find((section) => section.key === sectionKey) ?? null;
}

/** The question with that key in that section. Throws when it is gone: a sheet must never edit a question that was removed under it. */
export function questionAt(state: BuilderState, sectionKey: string, questionKey: string): BuilderQuestion {
  const question = sectionAt(state, sectionKey)?.questions.find((candidate) => candidate.key === questionKey);
  if (question === undefined || question === null) throw new Error('That question is no longer in this template.');
  return question;
}

/** The scoring weight of one question, or 1 when the question is gone. */
export function weightOf(state: BuilderState, sectionKey: string, questionKey: string): number {
  return sectionAt(state, sectionKey)?.questions.find((question) => question.key === questionKey)?.scoring_weight ?? 1;
}

/** `state` with the section replaced by what `change` answers for it; the same `state` when the section is not there or does not change. */
function changeSection(state: BuilderState, sectionKey: string, change: (section: BuilderSection) => BuilderSection): BuilderState {
  let changed = false;
  const sections = state.sections.map((section) => {
    if (section.key !== sectionKey) return section;
    const next = change(section);
    if (next === section) return section;
    changed = true;
    return next;
  });
  return changed ? { ...state, sections } : state;
}

function changeQuestion(state: BuilderState, sectionKey: string, questionKey: string, change: (question: BuilderQuestion) => BuilderQuestion): BuilderState {
  return changeSection(state, sectionKey, (section) => {
    let found = false;
    const questions = section.questions.map((question) => {
      if (question.key !== questionKey) return question;
      found = true;
      return change(question);
    });
    return found ? { ...section, questions } : section;
  });
}

/** `items` with the item at `from` taken out and put at `to`. */
function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length, Math.trunc(index)));
}

// ---------------------------------------------------------------------------------------------------------
// The template's own fields and its sections
// ---------------------------------------------------------------------------------------------------------

/** Changes the name, the description or the category. */
export function setTemplateFields(state: BuilderState, patch: { name?: string; description?: string; category?: string }): BuilderState {
  return { ...state, ...patch };
}

/** Adds an empty section at the end. */
export function addSection(state: BuilderState): { state: BuilderState; key: string } {
  const key = nextKey(state, 'sec');
  return { state: { ...state, sections: [...state.sections, newSection(key, '')] }, key };
}

export function renameSection(state: BuilderState, sectionKey: string, name: string): BuilderState {
  return changeSection(state, sectionKey, (section) => ({ ...section, name }));
}

/** Puts the section at `toIndex` (0 to the number of sections: the end is allowed). A key that is not there, or the place it already has, changes nothing. */
export function moveSectionTo(state: BuilderState, sectionKey: string, toIndex: number): BuilderState {
  const from = state.sections.findIndex((section) => section.key === sectionKey);
  if (from < 0) return state;
  const to = clampIndex(toIndex, state.sections.length - 1);
  return to === from ? state : { ...state, sections: moved(state.sections, from, to) };
}

/** One place up (`step` below 0) or down (above 0). The first section does not move up and the last does not move down. */
export function moveSection(state: BuilderState, sectionKey: string, step: number): BuilderState {
  const from = state.sections.findIndex((section) => section.key === sectionKey);
  if (from < 0) return state;
  return moveSectionTo(state, sectionKey, from + Math.sign(step));
}

/** A copy of the section right under it, with a copy of every question: new keys, no ids yet, " (copy)" after the name. */
export function duplicateSection(state: BuilderState, sectionKey: string): { state: BuilderState; key: string } {
  const from = state.sections.findIndex((section) => section.key === sectionKey);
  if (from < 0) return { state, key: sectionKey };
  const key = nextKey(state, 'sec');
  const firstQuestion = Number(nextKey(state, 'q').slice(QUESTION_KEY_PREFIX.length));
  const copy: BuilderSection = {
    ...state.sections[from],
    key,
    id: null,
    name: `${state.sections[from].name} (copy)`,
    questions: state.sections[from].questions.map((question, index): BuilderQuestion => {
      const questionKey = `${QUESTION_KEY_PREFIX}${String(firstQuestion + index)}`;
      return { ...question, key: questionKey, id: null, options: question.options === null ? null : { ...question.options } };
    }),
  };
  const sections = [...state.sections];
  sections.splice(from + 1, 0, copy);
  return { state: { ...state, sections }, key };
}

/** Removes the section with its questions. The last section stays: a template needs one. */
export function removeSection(state: BuilderState, sectionKey: string): BuilderState {
  if (state.sections.length <= 1) return state;
  const sections = state.sections.filter((section) => section.key !== sectionKey);
  return sections.length === state.sections.length ? state : { ...state, sections };
}

// ---------------------------------------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------------------------------------

/** Adds a Yes / No / N/A question at the end of the section, or right after `afterKey`. */
export function addQuestion(state: BuilderState, sectionKey: string, afterKey?: string | null): { state: BuilderState; key: string } {
  const key = nextKey(state, 'q');
  const question = newQuestion(key);
  const state2 = changeSection(state, sectionKey, (section) => {
    const at = afterKey === undefined || afterKey === null ? -1 : section.questions.findIndex((entry) => entry.key === afterKey);
    const questions = [...section.questions];
    questions.splice(at < 0 ? questions.length : at + 1, 0, question);
    return { ...section, questions };
  });
  return { state: state2, key };
}

/** Changes the text, the required mark, the flag, the weight, the type, the responses or the logic of one question. */
export function updateQuestion(
  state: BuilderState,
  sectionKey: string,
  questionKey: string,
  patch: Partial<Pick<BuilderQuestion, 'label' | 'required' | 'auto_fail' | 'scoring_weight' | 'type' | 'options' | 'logic'>>,
): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => ({ ...question, ...patch }));
}

/** Puts the question at `toIndex` inside its section. The place it already has, or a key that is not there, changes nothing. */
export function moveQuestionTo(state: BuilderState, sectionKey: string, questionKey: string, toIndex: number): BuilderState {
  return changeSection(state, sectionKey, (section) => {
    const from = section.questions.findIndex((question) => question.key === questionKey);
    if (from < 0) return section;
    const to = clampIndex(toIndex, section.questions.length - 1);
    return to === from ? section : { ...section, questions: moved(section.questions, from, to) };
  });
}

/** One place up (`step` below 0) or down (above 0) inside the section. */
export function moveQuestionBy(state: BuilderState, sectionKey: string, questionKey: string, step: number): BuilderState {
  const from = sectionAt(state, sectionKey)?.questions.findIndex((question) => question.key === questionKey) ?? -1;
  if (from < 0) return state;
  return moveQuestionTo(state, sectionKey, questionKey, from + Math.sign(step));
}

/** Takes the question out of its section and puts it in another one, at `toIndex` or at the end. It keeps its key and its id. */
export function moveQuestionToSection(state: BuilderState, fromSection: string, questionKey: string, toSection: string, toIndex?: number): BuilderState {
  if (fromSection === toSection) return toIndex === undefined ? state : moveQuestionTo(state, toSection, questionKey, toIndex);
  const question = sectionAt(state, fromSection)?.questions.find((entry) => entry.key === questionKey);
  if (question === undefined) return state;
  const without = removeQuestion(state, fromSection, questionKey);
  return changeSection(without, toSection, (section) => {
    const questions = [...section.questions];
    questions.splice(toIndex === undefined ? questions.length : clampIndex(toIndex, questions.length), 0, question);
    return { ...section, questions };
  });
}

/** A copy of the question right under it: a new key, no id yet, " (copy)" after the text. */
export function duplicateQuestion(state: BuilderState, sectionKey: string, questionKey: string): { state: BuilderState; key: string } {
  const key = nextKey(state, 'q');
  const state2 = changeSection(state, sectionKey, (section) => {
    const from = section.questions.findIndex((question) => question.key === questionKey);
    if (from < 0) return section;
    const source = section.questions[from];
    if (source === undefined) return section;
    const copy: BuilderQuestion = {
      ...source,
      key,
      id: null,
      label: `${source.label} (copy)`,
      options: source.options === null ? null : { ...source.options },
      logic: source.logic === null ? null : { ...source.logic, rules: source.logic.rules.map((rule) => ({ ...rule })) },
    };
    const questions = [...section.questions];
    questions.splice(from + 1, 0, copy);
    return { ...section, questions };
  });
  return { state: state2, key };
}

export function removeQuestion(state: BuilderState, sectionKey: string, questionKey: string): BuilderState {
  return changeSection(state, sectionKey, (section) => {
    const questions = section.questions.filter((question) => question.key !== questionKey);
    return questions.length === section.questions.length ? section : { ...section, questions };
  });
}

// ---------------------------------------------------------------------------------------------------------
// Types and what they start with
// ---------------------------------------------------------------------------------------------------------

const YES_NO_NA: QuestionOptions = {
  options: ['Yes', 'No', 'N/A'],
  scoring_enabled: true,
  scores: { Yes: 1, No: 0, 'N/A': 1 },
  colors: { Yes: '#04BFAE', No: '#E53935', 'N/A': '#888' },
  flagged: { No: true },
};

/** What each type starts with when it has nothing yet, and what a new Yes / No / N/A question always starts with (lines 508-541). */
const TWO_OPTIONS: QuestionOptions = { options: ['Option 1', 'Option 2'], scoring_enabled: true, scores: { 'Option 1': 1, 'Option 2': 0 }, colors: { 'Option 1': '#04BFAE', 'Option 2': '#E53935' }, flagged: {} };

const START: Partial<Record<QuestionType, QuestionOptions>> = {
  checkbox: TWO_OPTIONS,
  dropdown: TWO_OPTIONS,
  checkbox_timed: { options: ['Item 1', 'Item 2', 'Item 3'] },
  slider: { min: 0, max: 10, step: 1 },
  snagging_choice: YES_NO_NA,
  yes_no_na: YES_NO_NA,
};

function fresh(type: QuestionType): QuestionOptions {
  return JSON.parse(JSON.stringify(START[type] ?? {})) as QuestionOptions;
}

function hasResponses(options: QuestionOptions | null): boolean {
  return Array.isArray(options?.options);
}

/**
 * Gives the question another type. A type with responses starts with the website's values when the question has none, Yes / No / N/A
 * always starts afresh, and the other types keep whatever is stored, so changing back loses nothing. (The website also resets a slider
 * whose smallest value is 0; here a slider keeps its values once it has any.)
 */
export function setQuestionType(state: BuilderState, sectionKey: string, questionKey: string, type: QuestionType): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    const current = question.options;
    let options = current;
    if (type === 'checkbox' || type === 'dropdown' || type === 'checkbox_timed' || type === 'snagging_choice') {
      if (!hasResponses(current)) options = fresh(type);
    } else if (type === 'slider') {
      if (typeof current?.min !== 'number') options = fresh(type);
    } else if (type === 'yes_no_na') {
      options = fresh(type);
    }
    return { ...question, type, options };
  });
}

/** Puts a ready-made set in the question: its type, and every response with its score, its colour and its flag (lines 487-506). */
export function applyPreset(state: BuilderState, sectionKey: string, questionKey: string, preset: ResponsePreset): BuilderState {
  const scores: Record<string, number> = {};
  const colors: Record<string, string> = {};
  const flagged: Record<string, true> = {};
  for (const chip of preset.chips) {
    scores[chip.text] = chip.score;
    colors[chip.text] = chip.color;
    if (chip.flagged === true) flagged[chip.text] = true;
  }
  const options: QuestionOptions = { options: preset.chips.map((chip) => chip.text), scoring_enabled: true, scores, colors, flagged };
  return updateQuestion(state, sectionKey, questionKey, { type: preset.type, options });
}

/** The ready-made set whose responses, scores and flags a question has exactly, or null. */
export function presetOf(question: BuilderQuestion): ResponsePreset | null {
  return (
    RESPONSE_PRESETS.find((preset) => {
      if (preset.type !== question.type || responseTexts(question).length !== preset.chips.length) return false;
      return preset.chips.every((chip, index) => responseTexts(question)[index] === chip.text && responseScore(question, chip.text) === chip.score && responseFlagged(question, chip.text) === (chip.flagged === true));
    }) ?? null
  );
}

// ---------------------------------------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------------------------------------

/** The responses of a question with a list of them, in order. A Yes / No / N/A question with none yet shows the website's three. */
export function responseTexts(question: BuilderQuestion): string[] {
  const options: unknown = question.options?.options;
  const list = Array.isArray(options) ? options.filter((option): option is string => typeof option === 'string') : [];
  if (list.length === 0 && question.type === 'yes_no_na' && !Array.isArray(options)) return [...(YES_NO_NA.options as string[])];
  return list;
}

/** Whether each response has a score of its own (the website's Scoring switch). On unless it was switched off. */
export function scoringOn(question: BuilderQuestion): boolean {
  return question.options?.scoring_enabled !== false;
}

/** The score of a response: its own, else 1. */
export function responseScore(question: BuilderQuestion, option: string): number {
  const score: unknown = (question.options?.scores as Record<string, unknown> | undefined)?.[option];
  if (typeof score === 'number') return Number.isFinite(score) ? score : 1;
  if (typeof score === 'string' && score.trim() !== '') {
    const parsed = Number(score);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 1;
}

export function responseFlagged(question: BuilderQuestion, option: string): boolean {
  return Boolean((question.options?.flagged as Record<string, unknown> | undefined)?.[option]);
}

/** The response an inspection starts with, or null for none. */
export function defaultAnswer(question: BuilderQuestion): string | null {
  const value: unknown = question.options?.default_answer;
  return typeof value === 'string' && value !== '' ? value : null;
}

function record(options: QuestionOptions | null, name: string): Record<string, unknown> {
  const value = options?.[name];
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
}

/** The responses with a place to write: for a Yes / No / N/A question with none yet, the website's three. */
function writable(question: BuilderQuestion): QuestionOptions {
  if (responseTexts(question).length === 0 && question.type === 'yes_no_na') return fresh('yes_no_na');
  return question.options === null ? {} : { ...question.options };
}

/**
 * Adds a response at the end, with a score of 1 and a colour. (The website's new Yes / No / N/A question has no responses stored, and
 * its Add response then replaces Yes, No and N/A with one "Option 1"; here the three are kept and the new one comes after them.)
 */
export function addResponse(state: BuilderState, sectionKey: string, questionKey: string): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    const options = writable(question);
    const list = [...responseTexts(question)];
    const name = `Option ${String(list.length + 1)}`;
    list.push(name);
    options.options = list;
    if (typeDefOf(question.type).scored) {
      const scores = record(question.options, 'scores');
      const colors = record(question.options, 'colors');
      scores[name] = 1;
      colors[name] = '#888';
      options.scores = scores;
      options.colors = colors;
    }
    return { ...question, options };
  });
}

/** Removes the response at `index`, and with it its score, its flag, its colour and the default when that was this response. */
export function removeResponse(state: BuilderState, sectionKey: string, questionKey: string, index: number): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    const list = responseTexts(question);
    const name = list[index];
    if (name === undefined) return question;
    return { ...question, options: withoutName({ ...question.options, options: list.filter((_, at) => at !== index) }, name) };
  });
}

function withoutName(options: QuestionOptions, name: string): QuestionOptions {
  for (const field of ['scores', 'colors', 'flagged']) {
    const values = record(options, field);
    delete values[name];
    options[field] = values;
  }
  if (options.default_answer === name) delete options.default_answer;
  return options;
}

/** Gives the response at `index` another name. Its score, its flag, its colour and the default move with the name (lines 816-838). */
export function renameResponse(state: BuilderState, sectionKey: string, questionKey: string, index: number, text: string): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    const list = responseTexts(question);
    const oldName = list[index];
    if (oldName === undefined || oldName === text) return question;
    list[index] = text;
    const options: QuestionOptions = { ...question.options, options: list };
    for (const field of ['scores', 'colors', 'flagged']) {
      const values = record(question.options, field);
      if (Object.prototype.hasOwnProperty.call(values, oldName)) {
        values[text] = values[oldName];
        delete values[oldName];
      }
      options[field] = values;
    }
    if (options.default_answer === oldName) options.default_answer = text;
    return { ...question, options };
  });
}

export function setResponseScore(state: BuilderState, sectionKey: string, questionKey: string, option: string, score: number): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    const scores = record(question.options, 'scores');
    scores[option] = Number.isFinite(score) ? score : 0;
    return { ...question, options: { ...question.options, scores } };
  });
}

export function toggleResponseFlag(state: BuilderState, sectionKey: string, questionKey: string, option: string): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    const flagged = record(question.options, 'flagged');
    flagged[option] = !responseFlagged(question, option);
    return { ...question, options: { ...question.options, flagged } };
  });
}

export function setScoring(state: BuilderState, sectionKey: string, questionKey: string, enabled: boolean): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => ({ ...question, options: { ...question.options, scoring_enabled: enabled } }));
}

/** The response an inspection starts with; null for none. */
export function setDefaultAnswer(state: BuilderState, sectionKey: string, questionKey: string, option: string | null): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => ({ ...question, options: { ...question.options, default_answer: option } }));
}

/** The smallest value, the largest value or the step of a slider. */
export function setSlider(state: BuilderState, sectionKey: string, questionKey: string, field: 'min' | 'max' | 'step', value: number): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => ({ ...question, options: { ...writable(question), [field]: value } }));
}

/** The unit shown after a number (for example "°C"). */
export function setUnit(state: BuilderState, sectionKey: string, questionKey: string, unit: string): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => ({ ...question, options: { ...writable(question), unit } }));
}

// ---------------------------------------------------------------------------------------------------------
// Logic
// ---------------------------------------------------------------------------------------------------------

/**
 * The questions a rule of this question may compare it with: every saved question of the template that takes an answer, other than
 * this one (lines 950-960). A question that is not saved yet has no id for a rule to name.
 */
export function triggers(state: BuilderState, sectionKey: string, questionKey: string): BuilderQuestion[] {
  const result: BuilderQuestion[] = [];
  for (const section of state.sections) {
    for (const question of section.questions) {
      if (section.key === sectionKey && question.key === questionKey) continue;
      if (question.id === null || !typeDefOf(question.type).answerable) continue;
      result.push(question);
    }
  }
  return result;
}

/** The question a rule names, or null when it is gone or was never chosen. */
export function triggerOf(state: BuilderState, rule: LogicRule): BuilderQuestion | null {
  if (rule.question_id === null) return null;
  for (const section of state.sections) {
    const question = section.questions.find((candidate) => candidate.id === rule.question_id);
    if (question !== undefined) return question;
  }
  return null;
}

/** Switches the logic on, with no rule and ALL when there was none, or off. */
export function setLogicEnabled(state: BuilderState, sectionKey: string, questionKey: string, enabled: boolean): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    if (!enabled) return { ...question, logic: null };
    const logic: QuestionLogic = question.logic === null ? { enabled: true, condition: 'all', action: 'show', rules: [] } : { ...question.logic, enabled: true };
    return { ...question, logic };
  });
}

/** Every rule must match (`all`), or one is enough (`any`). */
export function setLogicCondition(state: BuilderState, sectionKey: string, questionKey: string, condition: LogicCondition): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => (question.logic === null ? question : { ...question, logic: { ...question.logic, condition } }));
}

export function addLogicRule(state: BuilderState, sectionKey: string, questionKey: string): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) =>
    question.logic === null ? question : { ...question, logic: { ...question.logic, rules: [...question.logic.rules, { question_id: null, operator: 'equals', value: '' }] } },
  );
}

export function updateLogicRule(state: BuilderState, sectionKey: string, questionKey: string, index: number, patch: Partial<Pick<LogicRule, 'question_id' | 'operator' | 'value'>>): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) => {
    const rule = question.logic?.rules[index];
    if (question.logic === null || rule === undefined) return question;
    const next: LogicRule = { ...rule, ...patch };
    // A rule that is answered or unanswered compares nothing.
    if (patch.operator === 'not_empty' || patch.operator === 'is_empty') next.value = '';
    const rules = [...question.logic.rules];
    rules[index] = next;
    return { ...question, logic: { ...question.logic, rules } };
  });
}

export function removeLogicRule(state: BuilderState, sectionKey: string, questionKey: string, index: number): BuilderState {
  return changeQuestion(state, sectionKey, questionKey, (question) =>
    question.logic === null ? question : { ...question, logic: { ...question.logic, rules: question.logic.rules.filter((_, at) => at !== index) } },
  );
}

/** The words of a comparison, as the sheet shows them. */
export function operatorLabel(operator: LogicOperator): string {
  return LOGIC_OPERATORS.find((entry) => entry.operator === operator)?.label ?? '';
}
