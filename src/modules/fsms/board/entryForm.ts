/**
 * The rules of the entry form, as pure functions: what a form starts with, what is missing, what a change is, and what is sent.
 * The server is the only judge of limits and flags (`evaluate` and `save_entry`); this file only mirrors what the server asks
 * of a request before it looks at it, so that the person is told at once instead of after a round trip:
 *
 *   - a required field must be filled (a tick and a checklist may be empty);
 *   - a number is a number between -60 and 1000, a comma counts as the decimal point;
 *   - a change to a value that was already recorded needs a reason of 3 characters; filling in a field that was empty (the
 *     `fill: "later"` fields) and changing the corrective action do not;
 *   - a deviation needs a corrective action of 4 characters.
 *
 * The comparison of "changed" is the server's (`FsmsController::a_save_entry`): both sides are made the way the server stores a
 * value, so "4.50" and 4.5 are the same, and a tick that is false is the same as no tick.
 */
import type { SaveEntryBody } from '../api';
import { CORRECTIVE_MIN, REASON_MIN, type FieldDef, type FormDef, type FsmsEntry, type FsmsSlot, type FsmsTile } from '../schemas';

/** What the form holds for a field: text for most kinds, true or false for a tick, the ticked area ids for a checklist. */
export type FormValue = string | boolean | number[];
export type FormState = Record<string, FormValue>;

/** The server's range for a number. */
export const NUMBER_MIN = -60;
export const NUMBER_MAX = 1000;

/** The longest a text may be (the server cuts it there). */
export const TEXT_MAX = 300;

/** The fields that apply to this piece of equipment (the dishwasher's fields differ for a machine with or without a display). */
export function fieldsFor(form: FormDef, tile: Pick<FsmsTile, 'has_display'> | null): FieldDef[] {
  const display = tile && tile.has_display !== null && tile.has_display !== undefined ? tile.has_display : true;
  return form.fields.filter((field) => !(field.when === 'has_display' && !display) && !(field.when === 'no_display' && display));
}

/** Whether a field has a value: a tick and a checklist are always "filled" (a tick that is off is still an answer). */
export function isFilled(field: FieldDef, value: FormValue | undefined): boolean {
  if (field.type === 'bool' || field.type === 'checklist') return true;
  if (value === undefined || value === null) return false;
  return typeof value === 'string' ? value.trim() !== '' : true;
}

/** The required fields that are empty, in the order of the form. */
export function missingRequired(fields: readonly FieldDef[], values: FormState): FieldDef[] {
  return fields.filter((field) => field.required && !isFilled(field, values[field.name]));
}

/** What a typed number is, or null when it is not one. A comma is read as a decimal point. */
export function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(',', '.');
  if (cleaned === '' || !/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** The sentence for a value the server would refuse, or null. Empty values are for the required check. */
export function fieldError(field: FieldDef, value: FormValue | undefined): string | null {
  if (field.type !== 'number' || typeof value !== 'string' || value.trim() === '') return null;
  const number = parseNumber(value);
  if (number === null) return `${field.label} must be a number`;
  if (number < NUMBER_MIN || number > NUMBER_MAX) return `${field.label}: that value is not possible`;
  return null;
}

/** What a number field accepts while typing: digits, one decimal point or comma, and a minus sign at the start. */
export function numberInput(text: string): string {
  let out = '';
  let seenPoint = false;
  for (const char of text) {
    if (char >= '0' && char <= '9') out += char;
    else if ((char === '.' || char === ',') && !seenPoint) {
      seenPoint = true;
      out += char;
    } else if ((char === '-' || char === '−') && out === '') out += '-';
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Starting values
// ---------------------------------------------------------------------------------------------------------

function textOf(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  return '';
}

function idsOf(value: unknown): number[] {
  return Array.isArray(value) ? value.map((item) => Number(item)).filter((item) => Number.isInteger(item)) : [];
}

/** One stored or sent value as the form holds it. */
export function toFormValue(field: FieldDef, value: unknown): FormValue {
  if (field.type === 'bool') return value === true || value === 1 || value === '1' || value === 'true';
  if (field.type === 'checklist') return idsOf(value);
  return textOf(value);
}

export interface StartOptions {
  /** A line to change: its values start the form. */
  entry?: Pick<FsmsEntry, 'data'> | null;
  /** Values to start from instead (a line the server refused, sent again): the same shape as `entry.data`. */
  values?: Record<string, unknown> | null;
  /** The expected check this line is for: its time and its team member are the start values of a new line. */
  slot?: Pick<FsmsSlot, 'time' | 'member'> | null;
  /** The resort's time now, `HH:MM`, for a time field that says `now`. Only on today. */
  now?: string | null;
  /** The day being filled in is today. */
  today: boolean;
}

/** The values a form starts with. A new line has every field empty, but the current time for a time field that says `now`. */
export function initialValues(fields: readonly FieldDef[], options: StartOptions): FormState {
  const source = options.entry?.data ?? options.values ?? null;
  const out: FormState = {};
  for (const field of fields) {
    if (source) {
      out[field.name] = toFormValue(field, source[field.name]);
    } else if (field.type === 'bool') {
      out[field.name] = false;
    } else if (field.type === 'checklist') {
      out[field.name] = [];
    } else if (field.type === 'time' && field.now) {
      out[field.name] = options.today ? (options.now ?? '') : (options.slot?.time ?? '');
    } else if (field.type === 'staff' && options.slot?.member) {
      out[field.name] = String(options.slot.member);
    } else {
      out[field.name] = '';
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Changes and the reason rule
// ---------------------------------------------------------------------------------------------------------

type Stored = string | number | boolean | number[] | null;

/** A value as the server keeps it: the form of the comparison. */
function stored(field: FieldDef, raw: unknown): Stored {
  if (field.type === 'bool') return raw === true || raw === 1 || raw === '1' || raw === 'true';
  if (field.type === 'checklist') return idsOf(raw);
  if (raw === null || raw === undefined || raw === '') return null;
  if (field.type === 'number') {
    const number = typeof raw === 'number' ? raw : parseNumber(String(raw));
    return number === null ? String(raw).trim() : Math.round(number * 100) / 100;
  }
  if (field.type === 'staff') {
    const id = Number(raw);
    return Number.isInteger(id) ? id : String(raw);
  }
  if (field.type === 'time') return String(raw).trim().slice(0, 5);
  return String(raw).trim().slice(0, TEXT_MAX);
}

export interface FieldChange {
  name: string;
  label: string;
  /** The field was empty before: filling it in (a later reading) needs no reason. */
  wasEmpty: boolean;
}

/** The fields whose value differs from the line's stored values, in the order of the form. */
export function changesOf(fields: readonly FieldDef[], old: Record<string, unknown>, values: FormState): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of fields) {
    const before = old[field.name];
    if (JSON.stringify(stored(field, before)) === JSON.stringify(stored(field, values[field.name]))) continue;
    changes.push({ name: field.name, label: field.label, wasEmpty: before === null || before === undefined || before === '' });
  }
  return changes;
}

export interface EditCheck {
  /** Nothing differs from the saved line, in its values or its corrective action. */
  unchanged: boolean;
  /** A value that was already recorded changes: the server refuses the save without a reason. */
  needsReason: boolean;
}

/** What changing a saved line amounts to: the server's rule (a change of a recorded value needs a reason; a later reading does not). */
export function checkEdit(
  fields: readonly FieldDef[],
  entry: Pick<FsmsEntry, 'data' | 'corrective_action'>,
  values: FormState,
  corrective: string,
): EditCheck {
  const changes = changesOf(fields, entry.data, values);
  const correctiveChanged = (entry.corrective_action ?? '').trim() !== corrective.trim();
  return {
    unchanged: changes.length === 0 && !correctiveChanged,
    needsReason: changes.some((change) => !change.wasEmpty),
  };
}

/** Whether a reason is long enough for the server. */
export function reasonOk(reason: string): boolean {
  return reason.trim().length >= REASON_MIN;
}

/** Whether a corrective action is long enough for the server. */
export function correctiveOk(text: string): boolean {
  return text.trim().length >= CORRECTIVE_MIN;
}

// ---------------------------------------------------------------------------------------------------------
// What is sent
// ---------------------------------------------------------------------------------------------------------

export interface BodyInput {
  tile: Pick<FsmsTile, 'form' | 'unit_id' | 'service'>;
  outletId: number;
  /** The day of the board (the server turns it into the period's own date). */
  date: string;
  fields: readonly FieldDef[];
  values: FormState;
  /** Sent only when there is one: a deviation needs it, and the server keeps what is sent otherwise. */
  corrective: string;
  /** The reason for changing a recorded value; sent only when it is given. */
  reason?: string;
  /** The line being changed. */
  entryId?: number | null;
}

/** The body of `save_entry`: the field values by name (only the fields of the form), and only what the server reads. */
export function buildSaveBody(input: BodyInput): SaveEntryBody {
  const data: SaveEntryBody['data'] = {};
  for (const field of input.fields) {
    const value = input.values[field.name];
    if (value === undefined) continue;
    data[field.name] = value;
  }
  const body: SaveEntryBody = { form: input.tile.form, outlet_id: input.outletId, date: input.date, data };
  if (input.tile.unit_id !== null && input.tile.unit_id !== undefined) body.unit_id = input.tile.unit_id;
  if (input.tile.service) body.service = input.tile.service;
  if (input.entryId) body.entry_id = input.entryId;
  const corrective = input.corrective.trim();
  if (corrective !== '') body.corrective_action = corrective;
  const reason = input.reason?.trim() ?? '';
  if (reason !== '') body.reason = reason;
  return body;
}

/** A text that changes whenever the values do: the key of one evaluation. */
export function valuesKey(values: FormState): string {
  return JSON.stringify(values);
}
