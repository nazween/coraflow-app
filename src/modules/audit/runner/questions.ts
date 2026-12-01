/**
 * What the runner knows about the questions of an inspection (task C-APP-AUD-02). Pure: nothing here reads a screen or the
 * phone.
 *
 * Every type the website's runner renders is here (public/audit/js/inspection-runner.js, and audit.md note 6 for the formats):
 *
 *   yes_no_na, dropdown     the option's text; `score` is the template's score for the option (else 1 for Yes, 0 for No)
 *   text, number, date,
 *   datetime, slider        the value as text (a datetime as the website's `datetime-local` value, "Y-m-dTHH:mm")
 *   checkbox                the indexes of the ticked options joined by "||"; the score is their sum
 *   checkbox_timed          a JSON list [{text, flagged, checks: {option: {checked, timestamp}}}]
 *   snagging                a JSON list [{text, flagged}]
 *   snagging_choice         a JSON list [{text, choice, flagged}]
 *   photo                   no answer text: the photos of the question (ca_inspection_photos)
 *   signature               no answer text: the signatures of the inspection (ca_inspection_signatures)
 *   section_header,
 *   instruction             no answer: a divider and a note between the questions
 *
 * The field names are the website's: `options_json.options`, `.scores`, `.flagged` and `.default_answer`, `logic_json.rules`,
 * and the question's `auto_fail` and `required`.
 *
 * A yes/no question with a `default_answer` that nobody answered gets that default, as on the website (`draft.ts`:
 * `defaultFills`): it is shown as answered and is the first batch the runner sends.
 */
import type { Inspection } from '../schemas';

/** A question row of `get_inspection`, as the core's schema lists it inside a section, and a section row. */
export type QuestionRow = Inspection['sections'][number]['questions'][number];
export type SectionRow = Inspection['sections'][number];

/** The default choices of a yes/no question and of a snagging question with a choice. */
export const DEFAULT_CHOICES: readonly string[] = ['Yes', 'No', 'N/A'];

/** The two types that have no answer: a divider and a note between the questions. */
export const NO_ANSWER_TYPES: readonly string[] = ['section_header', 'instruction'];

/** The types whose answer is a JSON list of items. */
export const LIST_TYPES: readonly string[] = ['snagging', 'snagging_choice', 'checkbox_timed'];

/** A question with the section it belongs to. */
export interface RunnerQuestion {
  question: QuestionRow;
  section: SectionRow;
}

/** What a person answered a question: the website's stored shape, or a change still on the phone. */
export interface GivenAnswer {
  answer_value: string | null;
  score?: number | null;
  is_flagged?: boolean;
}

/** One step of the walk: a question, a divider, a note, or the end. `number` is the question the header names (1 among the total). */
export type Step =
  | { kind: 'question'; number: number; question: RunnerQuestion }
  | { kind: 'label'; number: number; question: RunnerQuestion }
  | { kind: 'note'; number: number; question: RunnerQuestion }
  | { kind: 'finish'; number: number };

/** An item of a list answer. `choice` is for snagging_choice, `checks` for checkbox_timed. */
export interface SnagItem {
  text: string;
  flagged: boolean;
  choice?: string;
  checks?: Record<string, { checked: boolean; timestamp: string }>;
}

/** Reads a list of texts out of `options_json.options`; anything else is an empty list. */
function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** A number out of a template value ("1", 1, "0.5"), or null for anything else. */
function numeric(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** A member of a decoded JSON object (`options_json.scores`, `.flagged`), or undefined. */
function member(object: Record<string, unknown> | null | undefined, name: string, key: string): unknown {
  const value = object?.[name];
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** The options a question offers, as the website's runner lists them. */
export function optionsOf(question: QuestionRow): string[] {
  const options = texts(question.options_json?.options);
  if (options.length > 0) return options;
  return question.type === 'yes_no_na' || question.type === 'snagging_choice' ? [...DEFAULT_CHOICES] : [];
}

/** The score a template gives an option; null when it gives none. */
export function optionScore(question: QuestionRow, option: string): number | null {
  const own = numeric(member(question.options_json, 'scores', option));
  if (own !== null) return own;
  if (question.type === 'yes_no_na' || question.type === 'snagging_choice') return option === 'Yes' ? 1 : option === 'No' ? 0 : null;
  if (question.type === 'checkbox' || question.type === 'dropdown') return question.scoring_weight ?? 0;
  return null;
}

/** True when the template flags this option (`options_json.flagged`). */
export function optionFlagged(question: QuestionRow, option: string): boolean {
  return member(question.options_json, 'flagged', option) === true;
}

/** True when the template flags this option (`options_json.flagged`) or when it is a No on an auto-fail question. */
export function needsEvidence(question: QuestionRow, value: string | null | undefined): boolean {
  if (value === null || value === undefined || value === '') return false;
  if (member(question.options_json, 'flagged', value) === true) return true;
  return value === 'No' && question.auto_fail;
}

/** The rule the website's runner applies to `logic_json`: `enabled`, `condition` (any | all), `action` (show | hide), `rules[]`. */
export function isVisible(question: QuestionRow, answerValue: (questionId: number) => string | null | undefined): boolean {
  const logic = question.logic_json;
  if (!logic || logic.enabled !== true || !Array.isArray(logic.rules) || logic.rules.length === 0) return true;

  const met = (raw: unknown): boolean => {
    const rule = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    // A rule that names no question counts as met, as on the website.
    if (!rule.question_id) return true;
    const stored = answerValue(Number(rule.question_id));
    const value = stored ? String(stored) : '';
    switch (rule.operator) {
      case 'equals':
        return value === rule.value;
      case 'not_equals':
        return value !== rule.value;
      case 'not_empty':
        return value !== '';
      case 'is_empty':
        return value === '';
      default:
        return value === rule.value;
    }
  };
  const all = logic.condition === 'any' ? logic.rules.some(met) : logic.rules.every(met);
  return logic.action === 'hide' ? !all : all;
}

/**
 * Whether a question has an answer. A photo and a signature question have no answer text: the caller passes a marker
 * (any non-empty text) when the question has its files.
 */
export function isAnswered(question: QuestionRow, value: string | null | undefined): boolean {
  if (value === null || value === undefined || value === '') return false;
  if (question.type === 'checkbox') return checkedIndexes(value, optionsOf(question)).length > 0;
  if (LIST_TYPES.includes(question.type)) return listAnswered(listItems(value));
  return true;
}

/** The evidence a question has: its photos and its note. */
export interface Evidence {
  photos: number;
  notes: string;
}

/** The score and the flag a chosen option gives (yes/no and a dropdown): the template's score, and its flag or the auto-fail. */
export function choiceOf(question: QuestionRow, option: string): { score: number | null; flagged: boolean } {
  return { score: optionScore(question, option), flagged: needsEvidence(question, option) };
}

/** The template's default answer of a yes/no question (`options_json.default_answer`), or null. */
export function defaultOf(question: QuestionRow): string | null {
  if (question.type !== 'yes_no_na') return null;
  const value = question.options_json?.default_answer;
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * The score of a snagging list where each item has a choice: the scores of the choices added up, as the website works it out.
 * Null when the template gives no score for any chosen option.
 */
export function choiceListScore(question: QuestionRow, items: readonly SnagItem[]): number | null {
  let total = 0;
  let any = false;
  for (const item of items) {
    if (item.choice === undefined || item.choice === '') continue;
    // Only a score the template names counts here (the website does not fall back to 1 and 0 for a list).
    const score = numeric(member(question.options_json, 'scores', item.choice));
    if (score !== null) {
      total += score;
      any = true;
    }
  }
  return any ? total : null;
}

/** Why Next stops at a question: an unanswered required question, or an answer that needs evidence and has none. Null to go on. */
export type Block = 'required' | 'evidence';

export function blockFor(question: QuestionRow, answer: GivenAnswer | null, evidence: Evidence): Block | null {
  const value = question.type === 'photo' ? (evidence.photos > 0 ? 'photo' : null) : (answer?.answer_value ?? null);
  if (!isAnswered(question, value)) return question.required ? 'required' : null;
  if (needsEvidence(question, value) && evidence.photos === 0 && evidence.notes.trim() === '') return 'evidence';
  return null;
}

/** The option indexes a checkbox answer stores ("0||2||5"), and the older option texts ("Cola||Water"). Sorted, without doubles. */
export function checkedIndexes(value: string | null | undefined, options: readonly string[]): number[] {
  const parts = value ? value.split('||').filter((part) => part !== '') : [];
  const found = new Set<number>();
  for (const part of parts) {
    if (/^\d+$/.test(part) && Number(part) < options.length) found.add(Number(part));
    else {
      const at = options.indexOf(part);
      if (at >= 0) found.add(at);
    }
  }
  return [...found].sort((a, b) => a - b);
}

/** The text a checkbox answer stores for the ticked option indexes. */
export function checkboxValue(indexes: readonly number[]): string {
  return [...indexes].sort((a, b) => a - b).join('||');
}

/** The score of a checkbox answer: the scores of the ticked options added up. */
export function checkboxScore(question: QuestionRow, indexes: readonly number[]): number {
  const options = optionsOf(question);
  return indexes.reduce((sum, at) => sum + (optionScore(question, options[at] ?? '') ?? 0), 0);
}

/** The timed ticks of one item: `{option: {checked, timestamp}}`, each read loosely. */
function readChecks(raw: unknown): Record<string, { checked: boolean; timestamp: string }> | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).map(([option, check]) => {
      const source = typeof check === 'object' && check !== null ? (check as Record<string, unknown>) : {};
      return [option, { checked: source.checked === true || source.checked === 1, timestamp: typeof source.timestamp === 'string' ? source.timestamp : '' }];
    }),
  );
}

/** The items of a list answer (snagging, snagging_choice, checkbox_timed). The website's older object shape becomes one item. */
export function listItems(value: string | null | undefined): SnagItem[] {
  let raw: unknown;
  try {
    raw = value ? JSON.parse(value) : null;
  } catch {
    return [];
  }
  if (!Array.isArray(raw) && (typeof raw !== 'object' || raw === null)) return [];
  if (Array.isArray(raw)) {
    return raw.map((item): SnagItem => {
      const source = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
      const parsed: SnagItem = { text: typeof source.text === 'string' ? source.text : '', flagged: source.flagged === true || source.flagged === 1 };
      if (typeof source.choice === 'string') parsed.choice = source.choice;
      const checks = readChecks(source.checks);
      if (checks) parsed.checks = checks;
      return parsed;
    });
  }
  // The old shape is one unnamed item whose ticks are the whole object: {option: {checked, timestamp}}. Anything else is no list.
  const ticks = Object.entries(raw as Record<string, unknown>).filter(([, check]) => typeof check === 'object' && check !== null);
  return ticks.length > 0 ? [{ text: '', flagged: false, checks: readChecks(Object.fromEntries(ticks)) }] : [];
}

/** The JSON text a list answer stores. */
export function listValue(items: readonly SnagItem[]): string {
  return JSON.stringify(items);
}

/** The item a list starts with when it has none: the website's runner also shows one blank item. */
export function blankItem(type: string): SnagItem {
  const item: SnagItem = { text: '', flagged: false };
  if (type === 'snagging_choice') item.choice = '';
  if (type === 'checkbox_timed') item.checks = {};
  return item;
}

/** Whether a list answer says anything: an item with a text, a choice or a tick. */
export function listAnswered(items: readonly SnagItem[]): boolean {
  return items.some(
    (item) => item.text.trim() !== '' || (item.choice !== undefined && item.choice !== '') || Object.values(item.checks ?? {}).some((check) => check.checked),
  );
}

/** A timed tick as the website writes it: "22/11/2026 1405hrs" (the phone's own clock, as the website uses the browser's). */
export function timedStamp(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${String(date.getFullYear())} ${two(date.getHours())}${two(date.getMinutes())}hrs`;
}

/**
 * The steps of the walk: every question once, in the template's order, a question hidden by its logic left out, then the finish.
 * A section header and an instruction are steps of their own without an answer. `total` is the number of questions to answer.
 */
export function buildSteps(inspection: Inspection, answerValue: (questionId: number) => string | null | undefined): { steps: Step[]; total: number } {
  const steps: Step[] = [];
  let number = 0;
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      if (question.type === 'section_header') {
        steps.push({ kind: 'label', number: number + 1, question: { question, section } });
        continue;
      }
      if (question.type === 'instruction') {
        steps.push({ kind: 'note', number: number + 1, question: { question, section } });
        continue;
      }
      if (!isVisible(question, answerValue)) continue;
      number += 1;
      steps.push({ kind: 'question', number, question: { question, section } });
    }
  }
  steps.push({ kind: 'finish', number: Math.max(number, 1) });
  return { steps, total: number };
}

/** The words for an answer in a list (the section list, the report). */
export function answerText(question: QuestionRow, value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (question.type === 'checkbox') {
    const options = optionsOf(question);
    return checkedIndexes(value, options)
      .map((at) => options[at])
      .join(', ');
  }
  if (LIST_TYPES.includes(question.type)) {
    const items = listItems(value);
    return `${String(items.length)} ${items.length === 1 ? 'item' : 'items'}`;
  }
  return value;
}
