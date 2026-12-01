/**
 * Between the phone and the portal (task C-APP-AUD-04): the one `save_template` payload the app sends, a template read from the server,
 * what is checked before anything is sent, and what a refusal names.
 *
 * The payload is the website's own, key for key. Its `save()` (public/audit/js/template-builder.js lines 909-932) sends the template's
 * fields and, nested in it, every section with every question; the dispatcher (`AuditController::saveTemplate`, lines 702-796) then
 * rewrites the whole template from it: a section or question that is not in the payload is deleted (portal
 * docs/coraflow-native/api-v1/audit.md, note 5). Two things the website sends are worth knowing:
 *  - The template-level `scoring_enabled` and `auto_fail_enabled` are not in its payload, so the dispatcher writes 0 for both on every
 *    save (lines 712-713). Nothing on the portal reads them afterwards. The app sends the same keys, so it behaves the same.
 *  - A section id or question id that is not in the template yet goes out as 0, which the dispatcher turns into a new row.
 */
import { toFlag, toId, toNumber } from '../../schemas';
import { responseTexts } from './reducer';
import {
  DEFAULT_ICON_COLOR,
  LOGIC_OPERATORS,
  UNTITLED_QUESTION,
  WEIGHT_MAX,
  sectionStandIn,
  typeDefOf,
  type BuilderQuestion,
  type BuilderSection,
  type BuilderState,
  type Json,
  type LogicOperator,
  type LogicRule,
  type QuestionLogic,
  type QuestionOptions,
  type QuestionType,
  type TemplateSource,
} from './types';

// ---------------------------------------------------------------------------------------------------------
// The payload
// ---------------------------------------------------------------------------------------------------------

export interface SaveQuestion {
  id: number;
  type: string;
  label: string;
  required: 0 | 1;
  scoring_weight: number;
  auto_fail: 0 | 1;
  logic_json: QuestionLogic | null;
  options_json: QuestionOptions | null;
  sort_order: number;
}

export interface SaveSection {
  id: number;
  name: string;
  sort_order: number;
  repeat_enabled: 0 | 1;
  questions: SaveQuestion[];
}

/** The body of `POST /audit/write/save_template`. */
export interface SaveTemplatePayload {
  id: number;
  name: string;
  description: string;
  category: string;
  icon_color: string;
  sections: SaveSection[];
}

/**
 * The one payload of a save, built the way the website builds it (template-builder.js lines 909-932): the name is trimmed, a blank
 * section name becomes "Section <n>" and a blank question "Untitled Question", the place of each row in its list is its `sort_order`,
 * and a row the server does not know yet has id 0.
 */
export function buildSavePayload(state: BuilderState): SaveTemplatePayload {
  return {
    id: state.id ?? 0,
    name: state.name.trim(),
    description: state.description,
    category: state.category,
    icon_color: state.icon_color || DEFAULT_ICON_COLOR,
    sections: state.sections.map((section, sectionIndex) => ({
      id: section.id ?? 0,
      name: section.name.trim() || sectionStandIn(sectionIndex),
      sort_order: sectionIndex,
      repeat_enabled: section.repeat_enabled ? 1 : 0,
      questions: section.questions.map((question, questionIndex) => ({
        id: question.id ?? 0,
        type: question.type || 'yes_no_na',
        label: question.label.trim() || UNTITLED_QUESTION,
        required: question.required ? 1 : 0,
        // The stored weight as it is, 0 included: the website sends the column's text ("0.00" is truthy to its `|| 1`), so a question
        // that carries no points keeps 0. Only a new question starts at 1 (`newQuestion` in ./reducer).
        scoring_weight: Number.isFinite(question.scoring_weight) ? question.scoring_weight : 1,
        auto_fail: question.auto_fail ? 1 : 0,
        logic_json: question.logic || null,
        options_json: question.options || null,
        sort_order: questionIndex,
      })),
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Reading a template
// ---------------------------------------------------------------------------------------------------------

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  return value === null || value === undefined ? '' : String(value);
}

/** A JSON object as the website stores one. An array is not: the gateway turns an empty `{}` into `[]` (audit.md). */
function jsonObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function rows(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter((row): row is Json => typeof row === 'object' && row !== null && !Array.isArray(row)) : [];
}

function isOperator(value: unknown): value is LogicOperator {
  return LOGIC_OPERATORS.some((operator) => operator.operator === value);
}

function readRule(value: unknown): LogicRule {
  const rule = value === null || value === undefined ? {} : jsonObject(value) ?? {};
  const operator = isOperator(rule.operator) ? rule.operator : 'equals';
  return { ...rule, question_id: toId(rule.question_id), operator, value: text(rule.value) };
}

/** The logic as the builder reads it: the website's keys, with `rules` always a list. */
function readLogic(value: unknown): QuestionLogic | null {
  const logic = jsonObject(value);
  if (logic === null) return null;
  const rules = Array.isArray(logic.rules) ? logic.rules.map(readRule) : [];
  return { ...logic, enabled: Boolean(logic.enabled), condition: logic.condition === 'any' ? 'any' : 'all', rules };
}

/** `base`, or `base~2`, `base~3`, ... when two rows on the server share an id. */
function uniqueKey(base: string, used: Set<string>): string {
  let key = base;
  for (let n = 2; used.has(key); n += 1) key = `${base}~${n}`;
  used.add(key);
  return key;
}

/**
 * The editing state of a template the server answered (`get_template`): the payload shape plus a local key for every row. A row
 * without an id is left out, as on every list of the module. A number arrives as a number or as text and a flag as 0, 1, true or false;
 * both are read. Keys the app does not know inside `options_json` and `logic_json` are kept.
 */
export function toBuilderState(template: TemplateSource): BuilderState {
  const sectionKeys = new Set<string>();
  const questionKeys = new Set<string>();
  const sections: BuilderSection[] = [];
  for (const row of rows(template.sections)) {
    const id = toId(row.id);
    if (id === null) continue;
    const questions: BuilderQuestion[] = [];
    for (const question of rows(row.questions)) {
      const questionId = toId(question.id);
      if (questionId === null) continue;
      questions.push({
        key: uniqueKey(`q-${String(questionId)}`, questionKeys),
        id: questionId,
        // A type the app does not know is kept as it is (see `typeDefOf`).
        type: text(question.type) as QuestionType,
        label: text(question.label),
        required: toFlag(question.required),
        scoring_weight: toNumber(question.scoring_weight) ?? 1,
        auto_fail: toFlag(question.auto_fail),
        logic: readLogic(question.logic_json),
        options: jsonObject(question.options_json),
      });
    }
    sections.push({
      key: uniqueKey(`sec-${String(id)}`, sectionKeys),
      id,
      name: text(row.name),
      repeat_enabled: toFlag(row.repeat_enabled),
      questions,
    });
  }
  return {
    id: toId(template.id),
    name: text(template.name),
    description: text(template.description),
    category: text(template.category),
    icon_color: text(template.icon_color) || DEFAULT_ICON_COLOR,
    sections,
  };
}

// ---------------------------------------------------------------------------------------------------------
// What is checked before anything is sent
// ---------------------------------------------------------------------------------------------------------

export interface TemplateProblem {
  message: string;
  /** The section the problem is about, when it is about one. */
  section?: string;
  /** The question the problem is about, when it is about one. */
  question?: string;
}

export const NAME_MESSAGE = 'Please enter a template name.';
export const NO_SECTION_MESSAGE = 'A template needs at least one section.';
export const WEIGHT_MESSAGE = `The scoring weight must be a number from 0 to ${String(WEIGHT_MAX)}.`;
export const RESPONSE_NAME_MESSAGE = 'Give every response a name.';
export const RESPONSE_SAME_MESSAGE = 'Two responses have the same name. Give each one its own name.';

/**
 * True for a weight the server's DECIMAL(5,2) column can hold, from 0 to 999.99. 0 is a real value: a room status, a free text or a
 * header carries no points (portal migration normalize_minibar_checklist_weights), and the website keeps it on every save.
 */
export function weightIsAllowed(weight: number): boolean {
  return Number.isFinite(weight) && weight >= 0 && weight <= WEIGHT_MAX;
}

/** The problems of the responses of one question with a list of responses. */
function responseProblems(question: BuilderQuestion): string[] {
  if (!typeDefOf(question.type).choice) return [];
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const option of responseTexts(question)) {
    const name = option.trim();
    if (name === '') problems.push(RESPONSE_NAME_MESSAGE);
    else if (seen.has(name)) problems.push(RESPONSE_SAME_MESSAGE);
    seen.add(name);
  }
  return problems;
}

/**
 * What stops a save. The dispatcher checks nothing itself: a missing name is a PHP error on the server and comes back as a plain
 * "server error" (audit.md, note 5), so the app says it first. Responses need a name of their own because an answer is the text of the
 * response it was given (audit.md, note 6).
 */
export function validateTemplate(state: BuilderState): TemplateProblem[] {
  const problems: TemplateProblem[] = [];
  if (state.name.trim() === '') problems.push({ message: NAME_MESSAGE });
  if (state.sections.length === 0) problems.push({ message: NO_SECTION_MESSAGE });
  for (const section of state.sections) {
    for (const question of section.questions) {
      if (!weightIsAllowed(question.scoring_weight)) problems.push({ message: WEIGHT_MESSAGE, section: section.key, question: question.key });
      for (const message of responseProblems(question)) problems.push({ message, section: section.key, question: question.key });
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------
// A refusal
// ---------------------------------------------------------------------------------------------------------

export interface RefusalTargets {
  /** The keys of the sections the refusal names. */
  sections: string[];
  /** The keys of the questions the refusal names. */
  questions: string[];
}

/**
 * The sections and questions a refusal's `fields` names (an `ApiError`'s `fields`: field name to sentence). A field is read as a place
 * in the payload, `sections.2`, `sections[2].name`, `sections.0.questions.1.label`, or as a question the server knows, `question.55`.
 * A place that does not exist, and any other field, names nothing.
 */
export function refusalTargets(fields: unknown, state: BuilderState): RefusalTargets {
  const targets: RefusalTargets = { sections: [], questions: [] };
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return targets;
  for (const field of Object.keys(fields)) {
    const parts = field.split(/[.[\]]/).filter((part) => part !== '');
    if (parts[0] === 'sections' || parts[0] === 'section') {
      const index = Number(parts[1]);
      const section = parts[1] !== undefined && Number.isInteger(index) ? state.sections[index] : undefined;
      if (section === undefined) continue;
      if (parts[2] === 'questions' || parts[2] === 'question') {
        const questionIndex = Number(parts[3]);
        const question = parts[3] !== undefined && Number.isInteger(questionIndex) ? section.questions[questionIndex] : undefined;
        if (question !== undefined) targets.questions.push(question.key);
      } else {
        targets.sections.push(section.key);
      }
    } else if (parts[0] === 'question' || parts[0] === 'questions') {
      const id = toId(parts[1]);
      if (id === null) continue;
      for (const section of state.sections) {
        const question = section.questions.find((candidate) => candidate.id === id);
        if (question !== undefined) targets.questions.push(question.key);
      }
    }
  }
  return targets;
}

// ---------------------------------------------------------------------------------------------------------
// After a save: what the server holds
// ---------------------------------------------------------------------------------------------------------

/** How many questions each section has, in order: the shape of a template's rows. */
export function rowShape(state: BuilderState): number[] {
  return state.sections.map((section) => section.questions.length);
}

/**
 * True when `read` has the rows of `sent`, section for section and question for question. The dispatcher keeps the order of the payload
 * (`sort_order` is the place in it) and `get_template` answers in that order, so a row at the same place is the same row.
 */
export function sameRows(sent: BuilderState, read: BuilderState): boolean {
  if (sent.sections.length !== read.sections.length) return false;
  return sent.sections.every((section, index) => section.questions.length === read.sections[index]?.questions.length);
}

/**
 * `state` with the ids the server gave to the rows of `sent` in `read`, row for row by place; null when `read` does not have the rows
 * of `sent`, or `state` does not have them any more. The rows of `state` are those of `sent` with other text at most: while a save is
 * not settled, the builder adds, removes and moves nothing.
 */
export function adoptIds(state: BuilderState, sent: BuilderState, read: BuilderState): BuilderState | null {
  if (!sameRows(sent, read) || !sameRows(state, sent)) return null;
  return {
    ...state,
    id: read.id,
    sections: state.sections.map((section, index) => {
      // `sameRows` made sure every row of `state` has one of `read` at its place.
      const from = read.sections[index];
      return { ...section, id: from.id, questions: section.questions.map((question, at) => ({ ...question, id: from.questions[at].id })) };
    }),
  };
}

/**
 * A JSON value the way the server answers it (the gateway decodes it with PHP): the keys of an object in alphabetical order, and an
 * empty object and an empty list both an empty list.
 */
function asServerJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(asServerJson);
  if (typeof value === 'object' && value !== null) {
    const source = value as Record<string, unknown>;
    const keys = Object.keys(source).sort();
    return keys.length === 0 ? [] : Object.fromEntries(keys.map((key) => [key, asServerJson(source[key])]));
  }
  return value;
}

/** The payload of a state as the server answers it, with every id left out: two states with the same text are the same template. */
function templateText(state: BuilderState): string {
  const payload = buildSavePayload(state);
  // No JSON, an empty object and an empty list are all "nothing" to the server.
  const json = (value: unknown): unknown => (value === null || value === undefined ? [] : asServerJson(value));
  return JSON.stringify({
    ...payload,
    id: 0,
    sections: payload.sections.map((section) => ({
      ...section,
      id: 0,
      questions: section.questions.map((question) => ({ ...question, id: 0, logic_json: json(question.logic_json), options_json: json(question.options_json) })),
    })),
  });
}

/**
 * True when two states are the same template to the server: every field of the payload equal once the ids are left out and the JSON
 * columns are read as the server answers them. It tells that the server holds what was sent.
 */
export function sameTemplate(a: BuilderState, b: BuilderState): boolean {
  return templateText(a) === templateText(b);
}
