/**
 * What the attendance sheet endpoints answer (`GET /attendance-sheets`, `/new`, `/{id}` and the writes), checked with zod before a
 * screen sees it, and the types of a sheet that the whole module shares. The review task (HOD and HR) imports these and never
 * edits them.
 *
 * The answers are read tolerantly: a sheet or a row the app cannot make sense of (no id, no period) is left out of a list instead of
 * failing the whole list; a missing `can` flag is "no"; an unknown status is read as a draft, and the `can` flags are kept as the
 * server sent them, since what a person may do is always the server's word and never the status word. Nothing here keeps or logs
 * a name.
 */
import { z } from 'zod';

import type { Person } from '@/features/opskit';

/** The eight times of one day, in the order the sheet shows them. The last two are the overtime start and end. */
export const TIME_KEYS = ['shift1_in', 'shift1_out', 'break_in', 'break_out', 'shift2_in', 'shift2_out', 'ot_start', 'ot_end'] as const;
export type TimeKey = (typeof TIME_KEYS)[number];

/** The six usual (duty) times of a sheet. */
export const USUAL_TIME_KEYS = ['shift1_in', 'shift1_out', 'break_in', 'break_out', 'shift2_in', 'shift2_out'] as const;
export type UsualTimeKey = (typeof USUAL_TIME_KEYS)[number];

export type SheetStatus = 'draft' | 'submitted' | 'approved';

/** A day type as the server stores it: work, OFF, AL, RR, EL, SL, PH or blank. */
export type DayType = string;

export interface DayTypeChoice {
  key: DayType;
  /** "R&R" for RR, "" for blank. */
  label: string;
}

/** The types the portal has always had, in its order. Used when the server's answer has no list. */
export const DEFAULT_DAY_TYPES: readonly DayTypeChoice[] = [
  { key: 'work', label: 'Work' },
  { key: 'OFF', label: 'OFF' },
  { key: 'AL', label: 'AL' },
  { key: 'RR', label: 'R&R' },
  { key: 'EL', label: 'EL' },
  { key: 'SL', label: 'SL' },
  { key: 'PH', label: 'PH' },
  { key: 'blank', label: '' },
];

export interface Period {
  /** The start date, "YYYY-MM-21": what the app sends back as `period_start`. */
  key: string;
  /** "21 Nov 2026 – 20 Dec 2026". */
  label: string;
  start: string;
  end: string;
}

/** The shared person block. `id` is `users.id`, `staff_id` is the staff ID. */
export interface PersonRef {
  id: number | null;
  staff_id: string;
  name: string;
  avatar_url: string | null;
  department: string | null;
  position: string | null;
}

/** One sheet of a list: the owner's own list, the HOD's lists, sysadmin's staff list and (with `name`, `position`) the HR list. */
export interface SheetSummary {
  id: number;
  status: SheetStatus;
  period: Period;
  owner: PersonRef | null;
  department: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  /** A note from the HOD or HR waits for the owner (the text is in the full sheet). */
  return_note: boolean;
  /** Only in the HR list. */
  name: string | null;
  position: string | null;
}

export interface UsualTimes {
  shift1_in: string | null;
  shift1_out: string | null;
  break_in: string | null;
  break_out: string | null;
  shift2_in: string | null;
  shift2_out: string | null;
  /** ISO weekdays, 1 = Monday to 7 = Sunday (5 = Friday), sorted and unique. */
  weekly_off_days: number[];
}

export type DayTimes = Record<TimeKey, string | null>;

export interface SheetDay {
  /** "YYYY-MM-DD". */
  date: string;
  type: DayType;
  times: DayTimes;
  /** The overtime of the day as "h:mm", or null. */
  ot_hours: string | null;
  /** True when the overtime was typed rather than worked out from the OT start and end. */
  ot_typed: boolean;
  /** The day differs from the usual times. */
  edited: boolean;
}

export interface SheetCan {
  /** The owner of a draft: redraw the signature, submit. */
  edit: boolean;
  /** The owner, or sysadmin, of a draft: fill in the days. */
  fill: boolean;
  submit: boolean;
  withdraw: boolean;
  /** An HOD of the sheet's department, on a submitted sheet. */
  sign: boolean;
  send_back: boolean;
  /** HR, on an approved sheet. */
  return: boolean;
  /** There is a staff signature, so the sheet can be exported. */
  export: boolean;
}

export interface TrailEntry {
  at: string | null;
  at_label: string | null;
  text: string;
}

export interface Sheet {
  id: number;
  status: SheetStatus;
  period: Period;
  owner: PersonRef | null;
  name: string;
  position: string | null;
  department: string | null;
  usual: UsualTimes;
  rows: SheetDay[];
  day_types: DayTypeChoice[];
  has_staff_signature: boolean;
  has_hod_signature: boolean;
  has_last_hod_signature: boolean;
  return_note: string | null;
  returned_by: PersonRef | null;
  submitted_at: string | null;
  approved_at: string | null;
  approver: PersonRef | null;
  period_ended: boolean;
  can: SheetCan;
  /** Only for the portal Admin; null for everybody else. */
  trail: TrailEntry[] | null;
}

/** `GET /attendance-sheets`. Which sections show is decided by these flags, not by the person's role. */
export interface SheetList {
  mine: SheetSummary[];
  can_use: boolean;
  can_start: boolean;
  staff_sheets: SheetSummary[];
  is_hod: boolean;
  to_sign: SheetSummary[];
  signed: SheetSummary[];
  is_hr: boolean;
}

/** `GET /attendance-sheets/new?for=`. */
export interface NewSheetForm {
  periods: Period[];
  current: string | null;
  selected: string | null;
  has_last_signature: boolean;
  /** Sysadmin's list of people to start a sheet for; empty for everybody else. */
  staff_choices: Person[];
  /** Who `for` named, so the screen can say whose sheet it is. */
  for_user: PersonRef | null;
}

/** The body of `POST /attendance-sheets`. */
export interface CreateBody {
  period_start: string;
  signature?: string;
  use_last?: boolean;
  for_user?: string;
}

// ---------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------

const NO_CAN: SheetCan = { edit: false, fill: false, submit: false, withdraw: false, sign: false, send_back: false, return: false, export: false };

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);

const TIME_TEXT = /^(\d{2}):(\d{2})/;

/** "09:00", or "09:00:00" without its seconds; anything else (including an empty text) is no time. */
export function readTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = TIME_TEXT.exec(value.trim());
  return match ? `${match[1]}:${match[2]}` : null;
}

const personSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  avatar_url: optionalText,
  department: optionalText,
  position: optionalText,
});

/** A person block, or null when the answer has none (a deleted owner) or it is not one. */
export function parsePersonRef(raw: unknown): PersonRef | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const parsed = personSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const periodSchema = z.object({
  key: z.string().min(1),
  label: text,
  start: text,
  end: text,
});

function parsePeriod(raw: unknown): Period | null {
  const parsed = periodSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { key, label, start, end } = parsed.data;
  return { key, label: label || key, start: start || key, end };
}

const statusSchema = z.enum(['draft', 'submitted', 'approved']).catch('draft');

export function parseSummary(raw: unknown): SheetSummary | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const body = raw as Record<string, unknown>;
  const id = Number(body.id);
  const period = parsePeriod(body.period);
  if (!Number.isInteger(id) || id <= 0 || period === null) return null;
  return {
    id,
    status: statusSchema.parse(body.status),
    period,
    owner: parsePersonRef(body.owner),
    department: optionalText.parse(body.department),
    submitted_at: optionalText.parse(body.submitted_at),
    approved_at: optionalText.parse(body.approved_at),
    return_note: body.return_note === true || (typeof body.return_note === 'string' && body.return_note !== ''),
    name: optionalText.parse(body.name),
    position: optionalText.parse(body.position),
  };
}

function summaries(raw: unknown): SheetSummary[] {
  if (!Array.isArray(raw)) return [];
  const rows: SheetSummary[] = [];
  for (const row of raw) {
    const summary = parseSummary(row);
    if (summary) rows.push(summary);
  }
  return rows;
}

/** `GET /attendance-sheets`. Missing lists are empty and missing flags are "no". */
export function parseSheetList(raw: unknown): SheetList {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    mine: summaries(body.mine),
    can_use: body.can_use === true,
    can_start: body.can_start === true,
    staff_sheets: summaries(body.staff_sheets),
    is_hod: body.is_hod === true,
    to_sign: summaries(body.to_sign),
    signed: summaries(body.signed),
    is_hr: body.is_hr === true,
  };
}

/** Weekdays 1 to 7, sorted, without repeats. */
export function normaliseOffDays(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const days = new Set<number>();
  for (const entry of value) {
    const day = Number(entry);
    if (Number.isInteger(day) && day >= 1 && day <= 7) days.add(day);
  }
  return [...days].sort((a, b) => a - b);
}

function readUsual(raw: unknown): UsualTimes {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    shift1_in: readTime(body.shift1_in),
    shift1_out: readTime(body.shift1_out),
    break_in: readTime(body.break_in),
    break_out: readTime(body.break_out),
    shift2_in: readTime(body.shift2_in),
    shift2_out: readTime(body.shift2_out),
    weekly_off_days: normaliseOffDays(body.weekly_off_days),
  };
}

function readDay(raw: unknown): SheetDay | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const body = raw as Record<string, unknown>;
  const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
  if (date === null) return null;
  const given = typeof body.times === 'object' && body.times !== null ? (body.times as Record<string, unknown>) : {};
  const times = {} as DayTimes;
  for (const key of TIME_KEYS) times[key] = readTime(given[key]);
  const ot = typeof body.ot_hours === 'string' && body.ot_hours.trim() !== '' ? body.ot_hours.trim() : null;
  return {
    date,
    type: typeof body.type === 'string' && body.type !== '' ? body.type : 'blank',
    times,
    ot_hours: ot,
    ot_typed: body.ot_typed === true,
    edited: body.edited === true,
  };
}

function readDayTypes(raw: unknown): DayTypeChoice[] {
  if (!Array.isArray(raw)) return [...DEFAULT_DAY_TYPES];
  const types: DayTypeChoice[] = [];
  for (const row of raw) {
    if (typeof row !== 'object' || row === null) continue;
    const { key, label } = row as Record<string, unknown>;
    if (typeof key === 'string' && key !== '') types.push({ key, label: typeof label === 'string' ? label : '' });
  }
  return types.length > 0 ? types : [...DEFAULT_DAY_TYPES];
}

function readCan(raw: unknown): SheetCan {
  if (typeof raw !== 'object' || raw === null) return NO_CAN;
  const body = raw as Record<string, unknown>;
  return {
    edit: body.edit === true,
    fill: body.fill === true,
    submit: body.submit === true,
    withdraw: body.withdraw === true,
    sign: body.sign === true,
    send_back: body.send_back === true,
    return: body.return === true,
    export: body.export === true,
  };
}

function readTrail(raw: unknown): TrailEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const entries: TrailEntry[] = [];
  for (const row of raw) {
    if (typeof row !== 'object' || row === null) continue;
    const body = row as Record<string, unknown>;
    if (typeof body.text !== 'string' || body.text === '') continue;
    entries.push({ at: optionalText.parse(body.at), at_label: optionalText.parse(body.at_label), text: body.text });
  }
  return entries;
}

/**
 * One full sheet from an answer, or null when it is not one. A Summary (the answer of a write the caller may no longer open) has no
 * `can`, no `rows` and no `usual`, so it is not a sheet: `isFullSheet` tells the two apart.
 */
export function parseSheet(raw: unknown): Sheet | null {
  if (!isFullSheet(raw)) return null;
  const body = raw as Record<string, unknown>;
  const id = Number(body.id);
  const period = parsePeriod(body.period);
  if (!Number.isInteger(id) || id <= 0 || period === null) return null;
  const rows: SheetDay[] = [];
  for (const row of body.rows as unknown[]) {
    const day = readDay(row);
    if (day) rows.push(day);
  }
  return {
    id,
    status: statusSchema.parse(body.status),
    period,
    owner: parsePersonRef(body.owner),
    name: text.parse(body.name),
    position: optionalText.parse(body.position),
    department: optionalText.parse(body.department),
    usual: readUsual(body.usual),
    rows,
    day_types: readDayTypes(body.day_types),
    has_staff_signature: flag.parse(body.has_staff_signature),
    has_hod_signature: flag.parse(body.has_hod_signature),
    has_last_hod_signature: flag.parse(body.has_last_hod_signature),
    return_note: optionalText.parse(body.return_note),
    returned_by: parsePersonRef(body.returned_by),
    submitted_at: optionalText.parse(body.submitted_at),
    approved_at: optionalText.parse(body.approved_at),
    approver: parsePersonRef(body.approver),
    period_ended: flag.parse(body.period_ended),
    can: readCan(body.can),
    trail: readTrail(body.trail),
  };
}

/** The answer is the full sheet (it carries `can` and its rows), not a Summary. */
export function isFullSheet(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null) return false;
  const body = raw as Record<string, unknown>;
  return typeof body.can === 'object' && body.can !== null && Array.isArray(body.rows);
}

/** What a write answers: `{sheet}` is the full sheet, or the Summary when the caller can no longer open it. */
export interface WriteAnswer {
  sheet: Sheet | null;
  summary: SheetSummary | null;
}

export function parseWriteAnswer(raw: unknown): WriteAnswer {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const sheet = parseSheet(body.sheet);
  return { sheet, summary: sheet ? null : parseSummary(body.sheet) };
}

const choiceSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: z.string().min(1),
  name: text,
  department: optionalText,
  position: optionalText,
});

/** `GET /attendance-sheets/new`. A person without a staff ID cannot be chosen, so such a choice is left out. */
export function parseNewForm(raw: unknown): NewSheetForm {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const periods: Period[] = [];
  if (Array.isArray(body.periods)) {
    for (const row of body.periods) {
      const period = parsePeriod(row);
      if (period) periods.push(period);
    }
  }
  const staff: Person[] = [];
  if (Array.isArray(body.staff_choices)) {
    for (const row of body.staff_choices) {
      const parsed = choiceSchema.safeParse(row);
      if (parsed.success) staff.push({ ...parsed.data, avatar_url: null });
    }
  }
  return {
    periods,
    current: typeof body.current === 'string' ? body.current : null,
    selected: typeof body.selected === 'string' ? body.selected : null,
    has_last_signature: body.has_last_signature === true,
    staff_choices: staff,
    for_user: parsePersonRef(body.for_user),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------------------

/** What the server says when no period was chosen or the one chosen is not on offer. */
export const MESSAGE_PERIOD_REQUIRED = 'Choose one of the periods on offer.';
/** What the server says when no signature was drawn. */
export const MESSAGE_SIGNATURE_REQUIRED = 'Please draw your signature';

/** The label of a day type: the server's, "Blank" for the empty one and the key when the server does not know it. */
export function dayTypeLabel(key: DayType, choices: readonly DayTypeChoice[] = DEFAULT_DAY_TYPES): string {
  const choice = choices.find((candidate) => candidate.key === key);
  if (!choice) return key === 'blank' ? 'Blank' : key;
  return choice.label === '' ? 'Blank' : choice.label;
}
