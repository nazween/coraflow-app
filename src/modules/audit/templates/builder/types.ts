/**
 * What the template builder works with (task C-APP-AUD-04): the website's own question types and ready-made responses, and the shape
 * of a template while it is edited.
 *
 * The website's builder is `resources/views/audit/template_builder.blade.php`, which loads `public/audit/js/template-builder.js`.
 * Everything the app offers comes from that file: its 15 question types (lines 21-37), its ready-made responses (lines 40-47), the
 * values each type starts with (lines 508-541) and the one `save_template` payload it sends (lines 909-932). The server side is
 * `AuditController::saveTemplate` (lines 702-796).
 *
 * The editing state is that payload plus local ids. Every section and question has a `key` that never changes while the template is
 * edited on this phone, even before the server has given it an `id`; the payload carries the `id` alone.
 */
import type { IconName } from '@/ui';

// ---------------------------------------------------------------------------------------------------------
// Question types
// ---------------------------------------------------------------------------------------------------------

/** The 15 types of the website, in its own order (template-builder.js lines 21-37). */
export const QUESTION_TYPES = [
  'yes_no_na',
  'text',
  'number',
  'date',
  'datetime',
  'checkbox',
  'checkbox_timed',
  'dropdown',
  'slider',
  'photo',
  'signature',
  'snagging',
  'snagging_choice',
  'section_header',
  'instruction',
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

export function isQuestionType(value: unknown): value is QuestionType {
  return typeof value === 'string' && (QUESTION_TYPES as readonly string[]).includes(value);
}

export interface QuestionTypeDef {
  type: QuestionType;
  /** The website's own words for the type. */
  label: string;
  icon: IconName;
  /** The type has responses, each with a score, a flag and a default answer (the website's `hasScore`). */
  scored: boolean;
  /** The answer is picked from a list (the website's `isChoice`). */
  choice: boolean;
  /** The type takes an answer, so a rule of another question can refer to it (template-builder.js line 955). */
  answerable: boolean;
}

const DEFS: Readonly<Record<QuestionType, [label: string, icon: IconName, scored: boolean, choice: boolean, answerable: boolean]>> = {
  yes_no_na: ['Yes / No / N/A', 'check-circle', true, true, true],
  text: ['Text answer', 'pencil', false, false, true],
  number: ['Number', 'dialpad', false, false, true],
  date: ['Date', 'cal', false, false, true],
  datetime: ['Date & Time', 'clock', false, false, true],
  checkbox: ['Checkbox', 'check', true, true, true],
  checkbox_timed: ['Checkbox (Timed)', 'tasks', false, true, true],
  dropdown: ['Dropdown', 'chev-r', true, true, true],
  slider: ['Slider', 'wave', false, false, true],
  photo: ['Media', 'camera', false, false, false],
  signature: ['Signature', 'hand', false, false, false],
  snagging: ['Snagging List', 'clip', false, false, true],
  snagging_choice: ['Vacant Villa Inspection', 'door-in', true, true, true],
  section_header: ['Section Header', 'menu', false, false, false],
  instruction: ['Instruction', 'info', false, false, false],
};

/** Every type with what the builder needs to know about it. */
export const QUESTION_TYPE_DEFS: readonly QuestionTypeDef[] = QUESTION_TYPES.map((type) => {
  const [label, icon, scored, choice, answerable] = DEFS[type];
  return { type, label, icon, scored, choice, answerable };
});

/**
 * The definition of a type. A type the app does not know (one the website adds later) is shown as a text answer, as the website shows it
 * (line 196), and is sent back unchanged.
 */
export function typeDefOf(type: string): QuestionTypeDef {
  return QUESTION_TYPE_DEFS.find((def) => def.type === type) ?? QUESTION_TYPE_DEFS[1];
}

// ---------------------------------------------------------------------------------------------------------
// Ready-made responses
// ---------------------------------------------------------------------------------------------------------

export interface PresetChip {
  text: string;
  /** The website's own colour for the response, stored with the template and drawn by the website's runner. */
  color: string;
  score: number;
  flagged?: true;
}

export interface ResponsePreset {
  label: string;
  type: QuestionType;
  chips: readonly PresetChip[];
}

/** The website's ready-made multiple-choice responses (template-builder.js lines 40-47), with the values it stores for them. */
export const RESPONSE_PRESETS: readonly ResponsePreset[] = [
  { label: 'Yes / No / N/A', type: 'yes_no_na', chips: [{ text: 'Yes', color: '#04BFAE', score: 1 }, { text: 'No', color: '#E53935', score: 0, flagged: true }, { text: 'N/A', color: '#888', score: 1 }] },
  { label: 'Yes / No', type: 'yes_no_na', chips: [{ text: 'Yes', color: '#04BFAE', score: 1 }, { text: 'No', color: '#E53935', score: 0, flagged: true }] },
  { label: 'Good / Fair / Poor / N/A', type: 'checkbox', chips: [{ text: 'Good', color: '#04BFAE', score: 1 }, { text: 'Fair', color: '#FF9800', score: 0.5 }, { text: 'Poor', color: '#E53935', score: 0, flagged: true }, { text: 'N/A', color: '#888', score: 1 }] },
  { label: 'Safe / At Risk / N/A', type: 'checkbox', chips: [{ text: 'Safe', color: '#04BFAE', score: 1 }, { text: 'At Risk', color: '#FF9800', score: 0, flagged: true }, { text: 'N/A', color: '#888', score: 1 }] },
  { label: 'Pass / Fail / N/A', type: 'checkbox', chips: [{ text: 'Pass', color: '#04BFAE', score: 1 }, { text: 'Fail', color: '#E53935', score: 0, flagged: true }, { text: 'N/A', color: '#888', score: 1 }] },
  { label: 'Compliant / Non-Compliant', type: 'checkbox', chips: [{ text: 'Compliant', color: '#04BFAE', score: 1 }, { text: 'Non-Compliant', color: '#E53935', score: 0, flagged: true }] },
];

// ---------------------------------------------------------------------------------------------------------
// Logic
// ---------------------------------------------------------------------------------------------------------

/** The four comparisons of a rule, and the website's words for them (template-builder.js lines 982-985). */
export const LOGIC_OPERATORS = [
  { operator: 'equals', label: 'Is' },
  { operator: 'not_equals', label: 'Is not' },
  { operator: 'not_empty', label: 'Is answered' },
  { operator: 'is_empty', label: 'Is unanswered' },
] as const;
export type LogicOperator = (typeof LOGIC_OPERATORS)[number]['operator'];

export const LOGIC_CONDITIONS = [
  { value: 'all', label: 'All' },
  { value: 'any', label: 'Any' },
] as const;
export type LogicCondition = (typeof LOGIC_CONDITIONS)[number]['value'];

/** A JSON object of the website, kept as it is: a key the app does not know is passed on untouched. */
export type Json = Record<string, unknown>;

export interface LogicRule extends Json {
  /** The server's id of the question whose answer is compared. */
  question_id: number | null;
  operator: LogicOperator;
  value: string;
}

export interface QuestionLogic extends Json {
  enabled: boolean;
  /** Every rule must match, or one is enough. */
  condition: LogicCondition;
  rules: LogicRule[];
}

// ---------------------------------------------------------------------------------------------------------
// The editing state: the payload plus local ids
// ---------------------------------------------------------------------------------------------------------

/** `options_json` of a question: different keys per type (see `./reducer`), and always kept as the website wrote it. */
export type QuestionOptions = Json;

export interface BuilderQuestion {
  /** Local and stable: `q-<id>` for a saved question, `q-new-<n>` for one not saved yet. */
  key: string;
  /** The server's id; null until the saved template is read back. */
  id: number | null;
  /** A type the app does not know is kept as it is (see `typeDefOf`). */
  type: QuestionType;
  label: string;
  required: boolean;
  /** The points the question is worth (`scoring_weight`, a DECIMAL(5,2) on the server). */
  scoring_weight: number;
  /** "Flagged responses": a "No" is flagged for follow-up. */
  auto_fail: boolean;
  logic: QuestionLogic | null;
  options: QuestionOptions | null;
}

export interface BuilderSection {
  /** Local and stable: `sec-<id>` for a saved section, `sec-new-<n>` for one not saved yet. */
  key: string;
  id: number | null;
  name: string;
  repeat_enabled: boolean;
  questions: BuilderQuestion[];
}

export interface BuilderState {
  id: number | null;
  name: string;
  description: string;
  category: string;
  icon_color: string;
  sections: BuilderSection[];
}

/** A template as `get_template` answers it, loosely typed: the rows of three tables in one object. */
export interface TemplateSource {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  category?: unknown;
  icon_color?: unknown;
  sections?: unknown;
}

/** The website's default colour of a template (`saveTemplate`, line 711). */
export const DEFAULT_ICON_COLOR = '#F3955F';

/** The website's stand-ins in its payload (template-builder.js lines 917 and 923). */
export const UNTITLED_QUESTION = 'Untitled Question';
export function sectionStandIn(index: number): string {
  return `Section ${index + 1}`;
}

/** The column limits of the server: `ca_templates.name` and `ca_template_sections.name` are VARCHAR(300), `category` VARCHAR(100). */
export const TEMPLATE_NAME_MAX = 300;
export const CATEGORY_MAX = 100;
/** `scoring_weight` is DECIMAL(5,2). */
export const WEIGHT_MAX = 999.99;
