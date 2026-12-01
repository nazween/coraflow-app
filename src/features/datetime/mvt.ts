/**
 * Maldives time, as plain arithmetic.
 *
 * Maldives is a fixed UTC+05:00 with no daylight saving, so nothing here needs a timezone database and nothing reads the
 * phone's own zone. A moment is held as its wall clock in Maldives (`MvtParts`: year, month 1 to 12, day, hour, minute,
 * second). The only time the real clock is read is `nowMvt()` and `todayYmd()`, through `Date.now()`, so a test can fake it.
 *
 * Forbidden in this file, and checked by its test: the `Date` getters and setters that use the phone's zone (getHours,
 * getDate, getTimezoneOffset, ...), `toLocale*` and `Intl`. Instants are converted with the `getUTC*` methods and
 * `Date.UTC`, so every result is the same in UTC, Asia/Tokyo, America/New_York or anywhere else.
 *
 * This file must stay free of imports and of TypeScript that Node cannot strip by itself (enums, parameter properties): the
 * test runs it in plain Node under several zones.
 */

/** Maldives is this many minutes ahead of UTC, all year. */
export const MVT_OFFSET_MINUTES = 300;
/** The offset every datetime the app writes carries. */
export const MVT_OFFSET = '+05:00';

/** A wall clock in Maldives. `m` is 1 to 12 (not JavaScript's 0 to 11). */
export interface MvtParts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  ss: number;
}

/** The parts a caller may give: the day is required, the time of day defaults to 00:00:00. */
export interface MvtPartsInput {
  y: number;
  m: number;
  d: number;
  hh?: number;
  mm?: number;
  ss?: number;
}

/**
 * Anything that names a moment: parts, a "YYYY-MM-DD" date (taken as 00:00 on that day), an ISO 8601 text (taken in
 * Maldives time whatever its offset), epoch milliseconds or a Date.
 */
export type MvtInput = MvtPartsInput | string | number | Date;

/** One cell of `monthMatrix`. */
export interface MonthCell {
  /** "2026-11-22" */
  ymd: string;
  y: number;
  /** 1 to 12 */
  m: number;
  d: number;
  /** False for the days of the neighbouring months that fill the first and last row. */
  inMonth: boolean;
  /** 0 is Sunday. */
  weekday: number;
}

const MS_MINUTE = 60_000;
const MS_DAY = 86_400_000;
const OFFSET_MS = MVT_OFFSET_MINUTES * MS_MINUTE;

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*(Z|z|[+-]\d{2}(?::?\d{2})?)?$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

/** Epoch milliseconds of a UTC wall clock. `Date.UTC` treats years 0 to 99 as 1900 to 1999, so the year is set apart. */
function utcMs(y: number, m: number, d: number, hh: number, mm: number, ss: number): number {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  t.setUTCHours(hh, mm, ss, 0);
  return t.getTime();
}

/** The UTC fields of an instant, as parts. The caller shifts the instant first when it wants Maldives. */
function utcFields(ms: number): MvtParts | null {
  if (!Number.isFinite(ms)) return null;
  const t = new Date(ms);
  if (Number.isNaN(t.getTime())) return null;
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    hh: t.getUTCHours(),
    mm: t.getUTCMinutes(),
    ss: t.getUTCSeconds(),
  };
}

/** Days in a month. `month` is 1 to 12. */
export function daysInMonth(year: number, month: number): number {
  return new Date(utcMs(year, month + 1, 0, 0, 0, 0)).getUTCDate();
}

function whole(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
}

/** Whether the parts name a real moment: a day that exists, an hour 0 to 23, a minute and second 0 to 59. */
export function isValidParts(p: MvtPartsInput): boolean {
  if (!p || typeof p !== 'object') return false;
  const { y, m, d } = p;
  const hh = p.hh ?? 0;
  const mm = p.mm ?? 0;
  const ss = p.ss ?? 0;
  if (!whole(y, 1, 9999) || !whole(m, 1, 12)) return false;
  if (!whole(d, 1, daysInMonth(y, m))) return false;
  return whole(hh, 0, 23) && whole(mm, 0, 59) && whole(ss, 0, 59);
}

function full(p: MvtPartsInput): MvtParts {
  return { y: p.y, m: p.m, d: p.d, hh: p.hh ?? 0, mm: p.mm ?? 0, ss: p.ss ?? 0 };
}

/** True for a text that is only a date, "2026-11-22": shown without a time of day. */
function isDateOnlyText(value: MvtInput): boolean {
  return typeof value === 'string' && DATE_ONLY.test(value.trim());
}

// ------------------------------------------------------------------------------------------------ instants

/** The real moment of a wall clock in Maldives, as epoch milliseconds. */
export function toEpochMs(input: MvtInput): number {
  const p = need(input);
  return utcMs(p.y, p.m, p.d, p.hh, p.mm, p.ss) - OFFSET_MS;
}

/** The wall clock in Maldives at an epoch millisecond, or null for a number that is not a time. */
export function fromEpochMs(ms: number): MvtParts | null {
  if (typeof ms !== 'number') return null;
  return utcFields(ms + OFFSET_MS);
}

/** Now, as a wall clock in Maldives. Reads `Date.now()`, so a test can fake the clock. */
export function nowMvt(): MvtParts {
  return fromEpochMs(Date.now()) as MvtParts;
}

/** Today in Maldives, "2026-11-22". */
export function todayYmd(): string {
  return ymd(nowMvt());
}

/**
 * Parses an ISO 8601 text into the wall clock in Maldives, or null when it is not one. "2026-11-22T14:05:00+05:00",
 * "2026-11-22T09:05:00Z" (the same moment), "2026-11-22 14:05" and "2026-11-22" are all accepted. A text without an offset
 * is taken as Maldives time; a date alone is 00:00. Fractions of a second are dropped.
 */
export function parseIso(text: string): MvtParts | null {
  if (typeof text !== 'string') return null;
  const value = text.trim();
  if (DATE_ONLY.test(value)) return fromYmd(value);
  const match = ISO.exec(value);
  if (!match) return null;
  const parts: MvtParts = {
    y: Number(match[1]),
    m: Number(match[2]),
    d: Number(match[3]),
    hh: Number(match[4]),
    mm: Number(match[5]),
    ss: match[6] === undefined ? 0 : Number(match[6]),
  };
  if (!isValidParts(parts)) return null;
  const zone = match[7];
  if (zone === undefined) return parts;
  let offsetMinutes = 0;
  if (zone !== 'Z' && zone !== 'z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const digits = zone.slice(1).replace(':', '');
    const hours = Number(digits.slice(0, 2));
    const minutes = digits.length > 2 ? Number(digits.slice(2)) : 0;
    if (hours > 23 || minutes > 59) return null;
    offsetMinutes = sign * (hours * 60 + minutes);
  }
  // The wall clock written in that zone, moved to the same moment in Maldives.
  const instant = utcMs(parts.y, parts.m, parts.d, parts.hh, parts.mm, parts.ss) - offsetMinutes * MS_MINUTE;
  return utcFields(instant + OFFSET_MS);
}

/** Parses "YYYY-MM-DD" into parts at 00:00, or null when it is not a real date. */
export function fromYmd(text: string): MvtParts | null {
  if (typeof text !== 'string') return null;
  const match = DATE_ONLY.exec(text.trim());
  if (!match) return null;
  const parts: MvtParts = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]), hh: 0, mm: 0, ss: 0 };
  return isValidParts(parts) ? parts : null;
}

/** Whether a text is a real "YYYY-MM-DD" date. */
export function isValidYmd(text: unknown): text is string {
  return typeof text === 'string' && fromYmd(text) !== null;
}

/**
 * Anything that names a moment, as a wall clock in Maldives, or null when it does not name one. A "YYYY-MM-DD" text and
 * parts without a time are 00:00.
 */
export function toMvt(input: MvtInput | null | undefined): MvtParts | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return fromEpochMs(input);
  if (typeof input === 'string') return parseIso(input);
  if (input instanceof Date) return fromEpochMs(input.getTime());
  return isValidParts(input) ? full(input) : null;
}

function need(input: MvtInput | null | undefined): MvtParts {
  const parts = toMvt(input);
  if (!parts) throw new RangeError(`Not a date or time: ${show(input)}`);
  return parts;
}

function show(input: unknown): string {
  try {
    return typeof input === 'string' ? JSON.stringify(input) : JSON.stringify(input) ?? String(input);
  } catch {
    return String(input);
  }
}

// ------------------------------------------------------------------------------------------------ text forms

/**
 * Writes a wall clock in Maldives as the text the API takes: "2026-11-22T14:05:00+05:00". The seconds are 0 unless given.
 * Throws a RangeError for parts that are not a real moment.
 */
export function toIso(parts: MvtPartsInput): string {
  if (!isValidParts(parts)) throw new RangeError(`Not a date or time: ${show(parts)}`);
  const p = full(parts);
  return `${pad4(p.y)}-${pad2(p.m)}-${pad2(p.d)}T${pad2(p.hh)}:${pad2(p.mm)}:${pad2(p.ss)}${MVT_OFFSET}`;
}

/** The day as "2026-11-22" (the Maldives day of the moment), or "" when the input is not a moment. */
export function ymd(input: MvtInput | null | undefined): string {
  const p = toMvt(input);
  return p ? `${pad4(p.y)}-${pad2(p.m)}-${pad2(p.d)}` : '';
}

/** The time of day as "14:05" (24 hours), or "" when the input is not a moment. */
export function formatTime(input: MvtInput | null | undefined): string {
  const p = toMvt(input);
  return p ? `${pad2(p.hh)}:${pad2(p.mm)}` : '';
}

/** "HH:MM" from parts of a time of day, with the hour and the minute each two digits. */
export function timeText(hh: number, mm: number): string {
  return `${pad2(hh)}:${pad2(mm)}`;
}

/** Reads "HH:MM", "H:MM" or "HH:MM:SS" (the seconds are dropped) into an hour and a minute, or null. */
export function parseTime(text: string | null | undefined): { hh: number; mm: number } | null {
  if (typeof text !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  return hh <= 23 && mm <= 59 ? { hh, mm } : null;
}

/** 0 for Sunday to 6 for Saturday, in Maldives. */
export function weekdayOf(input: MvtInput): number {
  const p = need(input);
  return new Date(utcMs(p.y, p.m, p.d, 0, 0, 0)).getUTCDay();
}

function dayText(p: MvtParts, withYear: boolean): string {
  const base = `${WEEKDAYS_SHORT[weekdayOf(p)]} ${p.d} ${MONTHS_SHORT[p.m - 1]}`;
  return withYear ? `${base} ${p.y}` : base;
}

/** "Sun 22 Nov", or "" when the input is not a moment. */
export function formatDay(input: MvtInput | null | undefined): string {
  const p = toMvt(input);
  return p ? dayText(p, false) : '';
}

/** "Sun 22 Nov 2026", or "". */
export function formatDate(input: MvtInput | null | undefined): string {
  const p = toMvt(input);
  return p ? dayText(p, true) : '';
}

/** "Sunday, 22 November 2026", or "". This is what a screen reader says for a day. */
export function formatLong(input: MvtInput | null | undefined): string {
  const p = toMvt(input);
  return p ? `${WEEKDAYS_LONG[weekdayOf(p)]}, ${p.d} ${MONTHS_LONG[p.m - 1]} ${p.y}` : '';
}

/** "Sun 22 Nov 2026, 14:05", or "". */
export function formatDateTime(input: MvtInput | null | undefined): string {
  const p = toMvt(input);
  return p ? `${dayText(p, true)}, ${timeText(p.hh, p.mm)}` : '';
}

/** "November 2026", or "". */
export function formatMonth(input: MvtInput | null | undefined): string {
  const p = toMvt(input);
  return p ? `${MONTHS_LONG[p.m - 1]} ${p.y}` : '';
}

/**
 * A start and an optional end as one line:
 *   "Sun 22 Nov, 14:05"                       a start alone
 *   "Sun 22 Nov, 14:05 to 16:00"              the same day
 *   "Sun 22 Nov, 14:05 to Mon 23 Nov, 09:00"  different days
 *   "Sun 22 Nov to Tue 24 Nov"                dates alone ("YYYY-MM-DD" texts) show no time
 * The year is added to both ends only when they fall in different years. Returns "" when the start is not a moment; an end
 * that is not a moment is treated as no end.
 */
export function formatRange(start: MvtInput | null | undefined, end?: MvtInput | null): string {
  const a = toMvt(start);
  if (!a) return '';
  const b = end === null || end === undefined ? null : toMvt(end);
  const aOnly = isDateOnlyText(start as MvtInput);
  const bOnly = b !== null && isDateOnlyText(end as MvtInput);
  const withYear = b !== null && a.y !== b.y;
  const side = (p: MvtParts, dateOnly: boolean) =>
    dateOnly ? dayText(p, withYear) : `${dayText(p, withYear)}, ${timeText(p.hh, p.mm)}`;
  if (!b) return side(a, aOnly);
  if (a.y === b.y && a.m === b.m && a.d === b.d) {
    if (aOnly && bOnly) return side(a, true);
    if (aOnly || bOnly) return `${side(a, aOnly)} to ${side(b, bOnly)}`;
    if (a.hh === b.hh && a.mm === b.mm) return side(a, false);
    return `${side(a, false)} to ${timeText(b.hh, b.mm)}`;
  }
  return `${side(a, aOnly)} to ${side(b, bOnly)}`;
}

/** A length of time in minutes as "45 min", "2 h", "2 h 15 min", "3 days" or "3 days 4 h". Negative or not a number is "". */
export function minutesLabel(total: number): string {
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) return '';
  const minutes = Math.floor(total);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
  }
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const dayWord = days === 1 ? 'day' : 'days';
  return hours === 0 ? `${days} ${dayWord}` : `${days} ${dayWord} ${hours} h`;
}

/**
 * How long a start-to-end span is, in words: "45 min", "1 h 30 min", "2 days 3 h". It is "" when either end is not a moment
 * or the end is before the start. When both ends are "YYYY-MM-DD" dates the span counts the days themselves, so one day
 * long is "1 day" and 22 to 24 November is "3 days", as a person would say it.
 */
export function durationLabel(start: MvtInput | null | undefined, end: MvtInput | null | undefined): string {
  const a = toMvt(start);
  const b = toMvt(end);
  if (!a || !b) return '';
  const span = toEpochMs(b) - toEpochMs(a);
  if (span < 0) return '';
  if (isDateOnlyText(start as MvtInput) && isDateOnlyText(end as MvtInput)) {
    const days = Math.round(span / MS_DAY) + 1;
    return `${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return minutesLabel(Math.floor(span / MS_MINUTE));
}

// ------------------------------------------------------------------------------------------------ arithmetic

/** The same wall clock `days` days later (earlier when negative). The time of day is kept. */
export function addDays(input: MvtInput, days: number): MvtParts {
  const p = need(input);
  if (!Number.isInteger(days)) throw new RangeError(`Days must be a whole number: ${String(days)}`);
  return utcFields(utcMs(p.y, p.m, p.d + days, p.hh, p.mm, p.ss)) as MvtParts;
}

/**
 * The same day `months` months later (earlier when negative), kept inside the month: 31 January plus one month is 28 (or
 * 29) February. The time of day is kept.
 */
export function addMonths(input: MvtInput, months: number): MvtParts {
  const p = need(input);
  if (!Number.isInteger(months)) throw new RangeError(`Months must be a whole number: ${String(months)}`);
  const index = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12 + 12) % 12 + 1;
  if (y < 1 || y > 9999) throw new RangeError(`Out of range: ${String(months)} months from ${ymd(p)}`);
  return { y, m, d: Math.min(p.d, daysInMonth(y, m)), hh: p.hh, mm: p.mm, ss: p.ss };
}

/** The first day of the month at 00:00. */
export function startOfMonth(input: MvtInput): MvtParts {
  const p = need(input);
  return { y: p.y, m: p.m, d: 1, hh: 0, mm: 0, ss: 0 };
}

/** The first day of the week at 00:00. `weekStartsOn` is 0 for Sunday to 6 for Saturday; the default is Monday. */
export function startOfWeek(input: MvtInput, weekStartsOn = 1): MvtParts {
  const p = need(input);
  const back = (weekdayOf(p) - weekStartsOn + 7) % 7;
  return addDays({ y: p.y, m: p.m, d: p.d }, -back);
}

/** Whether two moments fall on the same Maldives day. False when either is not a moment. */
export function isSameDay(a: MvtInput | null | undefined, b: MvtInput | null | undefined): boolean {
  const x = ymd(a);
  return x !== '' && x === ymd(b);
}

/** Whether two moments fall in the same Maldives month. */
export function isSameMonth(a: MvtInput | null | undefined, b: MvtInput | null | undefined): boolean {
  const x = toMvt(a);
  const y = toMvt(b);
  return x !== null && y !== null && x.y === y.y && x.m === y.m;
}

/** Negative when `a` is earlier than `b`, positive when later, 0 for the same moment. Both must be moments. */
export function compareMoments(a: MvtInput, b: MvtInput): number {
  return Math.sign(toEpochMs(a) - toEpochMs(b));
}

/** Negative, 0 or positive for two days, ignoring the time of day. Both must be moments. */
export function compareDays(a: MvtInput, b: MvtInput): number {
  const x = need(a);
  const y = need(b);
  return Math.sign(utcMs(x.y, x.m, x.d, 0, 0, 0) - utcMs(y.y, y.m, y.d, 0, 0, 0));
}

/** The number of days from `a` to `b` (negative when `b` is earlier), counting calendar days, not 24-hour spans. */
export function diffDays(a: MvtInput, b: MvtInput): number {
  const x = need(a);
  const y = need(b);
  return Math.round((utcMs(y.y, y.m, y.d, 0, 0, 0) - utcMs(x.y, x.m, x.d, 0, 0, 0)) / MS_DAY);
}

/** Keeps a "YYYY-MM-DD" day between an optional lowest and highest day. */
export function clampYmd(value: string, min?: string | null, max?: string | null): string {
  let out = value;
  if (min && compareDays(out, min) < 0) out = ymd(min);
  if (max && compareDays(out, max) > 0) out = ymd(max);
  return out;
}

// ------------------------------------------------------------------------------------------------ the month grid

/** The letters over the columns of a month grid, in the order the week starts: "M T W T F S S" for Monday. */
export function weekdayLetters(weekStartsOn = 1): string[] {
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  return Array.from({ length: 7 }, (_, i) => letters[(weekStartsOn + i) % 7]);
}

/**
 * The days of a month as six rows of seven, the way a month grid shows them: the rows start on `weekStartsOn` (0 Sunday to
 * 6 Saturday, default Monday 1) and the days of the neighbouring months fill the first and last row with `inMonth: false`.
 * `month` is 1 to 12.
 */
export function monthMatrix(year: number, month: number, weekStartsOn = 1): MonthCell[][] {
  if (!whole(year, 1, 9999) || !whole(month, 1, 12)) throw new RangeError(`Not a month: ${String(year)}-${String(month)}`);
  if (!whole(weekStartsOn, 0, 6)) throw new RangeError(`weekStartsOn is 0 to 6: ${String(weekStartsOn)}`);
  const first = weekdayOf({ y: year, m: month, d: 1 });
  const lead = (first - weekStartsOn + 7) % 7;
  const rows: MonthCell[][] = [];
  for (let r = 0; r < 6; r += 1) {
    const row: MonthCell[] = [];
    for (let c = 0; c < 7; c += 1) {
      const p = utcFields(utcMs(year, month, 1 - lead + r * 7 + c, 0, 0, 0)) as MvtParts;
      row.push({
        ymd: `${pad4(p.y)}-${pad2(p.m)}-${pad2(p.d)}`,
        y: p.y,
        m: p.m,
        d: p.d,
        inMonth: p.y === year && p.m === month,
        weekday: (weekStartsOn + c) % 7,
      });
    }
    rows.push(row);
  }
  return rows;
}

// ------------------------------------------------------------------------------------------------ small helpers

/** A moment from a day and a time of day: ("2026-11-22", "14:05") is "2026-11-22T14:05:00+05:00". Null when either is bad. */
export function combineIso(day: string, time: string): string | null {
  const d = fromYmd(day);
  const t = parseTime(time);
  return d && t ? toIso({ y: d.y, m: d.m, d: d.d, hh: t.hh, mm: t.mm }) : null;
}

/** Minutes since midnight of a moment's Maldives time of day. */
export function minuteOfDay(input: MvtInput): number {
  const p = need(input);
  return p.hh * 60 + p.mm;
}
