/**
 * Dates and times for people, always in Maldives time (Indian/Maldives, UTC+5, no daylight saving), whatever zone the
 * phone is set to. The server sends ISO 8601 with an offset; nothing here reads the phone's own zone.
 *
 * Every function takes a string, a number (epoch milliseconds) or a Date and answers an empty string when the input is
 * missing or not a real date, so a screen can write `formatDate(x) || '–'`.
 *
 * The year, month and day parts come from `Intl.DateTimeFormat` with the zone named. The month names and the layout
 * ("12 Nov 2026", "08:05") are written here, so they do not change with the phone's language or the engine's locale data.
 * If an engine cannot do the zone, the fixed +05:00 offset gives the same answers.
 */

export const MALDIVES_TIME_ZONE = 'Indian/Maldives';

/** Maldives is UTC+5 all year. Used only if Intl cannot resolve the zone, and for text that carries no offset. */
const MALDIVES_OFFSET_MINUTES = 5 * 60;

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

const MONTHS = [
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
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export type DateInput = string | number | Date | null | undefined;

export interface DateOptions {
  /**
   * When to show the year. "always" (default) is "12 Nov 2026"; "never" is "12 Nov"; "auto" leaves it out for a date in
   * the current Maldives year and shows it for any other year.
   */
  year?: 'always' | 'never' | 'auto';
  /** Put the short weekday in front: "Thu, 12 Nov 2026". */
  weekday?: boolean;
  /** What "now" is, for `year: 'auto'`. Default: the clock. */
  now?: DateInput;
}

/** A moment as Maldives sees it. */
interface Parts {
  year: number;
  /** 1 to 12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0 is Sunday */
  weekday: number;
}

// ---------------------------------------------------------------------------------------------------------
// Reading the input
// ---------------------------------------------------------------------------------------------------------

/** date, optional time, optional zone: "2026-11-12", "2026-11-12T08:05:09.123+05:00", "2026-11-12 08:05", "...Z" */
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Epoch milliseconds of an ISO-like string, or null. Text without an offset is Maldives time. */
function parseText(text: string): number | null {
  const match = ISO.exec(text.trim());
  if (!match) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0', fraction = '', zone] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  let offsetMinutes = MALDIVES_OFFSET_MINUTES;
  if (zone) {
    if (zone.toUpperCase() === 'Z') {
      offsetMinutes = 0;
    } else {
      const digits = zone.slice(1).replace(':', '');
      const offsetHours = Number(digits.slice(0, 2));
      const offsetRest = digits.length > 2 ? Number(digits.slice(2)) : 0;
      if (offsetHours > 23 || offsetRest > 59) return null;
      offsetMinutes = (zone.startsWith('-') ? -1 : 1) * (offsetHours * 60 + offsetRest);
    }
  }

  const millis = Number(`${fraction}00`.slice(0, 3));
  return Date.UTC(year, month - 1, day, hour, minute, second, millis) - offsetMinutes * MS_PER_MINUTE;
}

/** Epoch milliseconds of any accepted input, or null when it is not a real moment. */
function toInstant(input: DateInput): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'string') return parseText(input);
  const value = input instanceof Date ? input.getTime() : input;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// ---------------------------------------------------------------------------------------------------------
// Maldives wall-clock parts
// ---------------------------------------------------------------------------------------------------------

let formatter: Intl.DateTimeFormat | null | undefined;

function getFormatter(): Intl.DateTimeFormat | null {
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: MALDIVES_TIME_ZONE,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
      });
    } catch {
      formatter = null;
    }
  }
  return formatter;
}

function weekdayOf(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function partsFromIntl(instant: number): Parts | null {
  const intl = getFormatter();
  if (!intl) return null;
  try {
    const found: Record<string, number> = {};
    for (const part of intl.formatToParts(instant)) {
      // A dayPeriod ("PM") means the engine ignored hourCycle 'h23' and gave a 12-hour clock: use the offset instead.
      if (part.type === 'dayPeriod') return null;
      found[part.type] = Number(part.value);
    }
    const { year, month, day, hour, minute } = found;
    if (![year, month, day, hour, minute].every((value) => Number.isFinite(value))) return null;
    return { year, month, day, hour: hour % 24, minute, weekday: weekdayOf(year, month, day) };
  } catch {
    return null;
  }
}

function partsFromOffset(instant: number): Parts {
  const shifted = new Date(instant + MALDIVES_OFFSET_MINUTES * MS_PER_MINUTE);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  };
}

function partsOf(instant: number): Parts {
  return partsFromIntl(instant) ?? partsFromOffset(instant);
}

/** The Maldives calendar day as a whole number, so "yesterday" is a subtraction. */
function dayNumber(parts: Parts): number {
  return Math.round(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY);
}

const pad2 = (value: number) => (value < 10 ? `0${value}` : String(value));

function nowInstant(now: DateInput): number {
  return toInstant(now) ?? Date.now();
}

// ---------------------------------------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------------------------------------

function dateText(parts: Parts, nowParts: Parts, options: DateOptions): string {
  const year = options.year ?? 'always';
  const showYear = year === 'always' || (year === 'auto' && parts.year !== nowParts.year);
  const core = `${parts.day} ${MONTHS[parts.month - 1].slice(0, 3)}${showYear ? ` ${parts.year}` : ''}`;
  return options.weekday ? `${WEEKDAYS[parts.weekday]}, ${core}` : core;
}

/** "12 Nov 2026". Options: `year` ("always", "never", "auto"), `weekday`. */
export function formatDate(input: DateInput, options: DateOptions = {}): string {
  const instant = toInstant(input);
  if (instant === null) return '';
  const parts = partsOf(instant);
  const nowParts = options.year === 'auto' ? partsOf(nowInstant(options.now)) : parts;
  return dateText(parts, nowParts, options);
}

/** "08:05", 24-hour. */
export function formatTime(input: DateInput): string {
  const instant = toInstant(input);
  if (instant === null) return '';
  const { hour, minute } = partsOf(instant);
  return `${pad2(hour)}:${pad2(minute)}`;
}

/** "12 Nov 2026, 08:05". Takes the options of `formatDate`. */
export function formatDateTime(input: DateInput, options: DateOptions = {}): string {
  const date = formatDate(input, options);
  return date === '' ? '' : `${date}, ${formatTime(input)}`;
}

/**
 * How long ago, for a list row:
 * - under a minute: "Just now" (a time a little in the future, from a clock that runs ahead, counts too);
 * - under an hour: "N min ago";
 * - later the same Maldives day: the time, "09:30";
 * - the day before: "Yesterday";
 * - anything else: "12 Nov", with the year when it is not this year ("12 Nov 2025").
 *
 * `now` is for tests; the default is the clock.
 */
export function relativeTime(input: DateInput, now?: DateInput): string {
  const instant = toInstant(input);
  if (instant === null) return '';
  const current = nowInstant(now);
  const elapsed = current - instant;

  if (Math.abs(elapsed) < MS_PER_MINUTE) return 'Just now';
  if (elapsed > 0 && elapsed < 60 * MS_PER_MINUTE) return `${Math.floor(elapsed / MS_PER_MINUTE)} min ago`;

  const parts = partsOf(instant);
  const nowParts = partsOf(current);
  const daysAgo = dayNumber(nowParts) - dayNumber(parts);
  if (daysAgo === 0) return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
  if (daysAgo === 1) return 'Yesterday';
  return dateText(parts, nowParts, { year: 'auto' });
}

/**
 * The heading of a group in a dated list: "Today", "Yesterday", or the date ("12 Nov", "12 Nov 2025"), by the Maldives
 * calendar day. `now` is for tests.
 */
export function dayGroup(input: DateInput, now?: DateInput): string {
  const instant = toInstant(input);
  if (instant === null) return '';
  const current = nowInstant(now);
  const parts = partsOf(instant);
  const nowParts = partsOf(current);
  const daysAgo = dayNumber(nowParts) - dayNumber(parts);
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return dateText(parts, nowParts, { year: 'auto' });
}

/**
 * The name of a month: "November" (`style` "long", the default) or "Nov" ("short").
 * Give it a month number (a whole number from 1 to 12), or a date to name that date's month in Maldives time.
 * A larger number is epoch milliseconds, as everywhere else in this file. A small whole number outside 1 to 12 (such as
 * a 0-based index or 13) gives an empty string: it is a mistake, not a real moment.
 */
/** Below this, a number given to `monthName` is not taken as epoch milliseconds (100 seconds after 1970). */
const SMALLEST_TIMESTAMP = 100_000;

export function monthName(value: DateInput, style: 'long' | 'short' = 'long'): string {
  let month: number;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12) {
    month = value;
  } else if (typeof value === 'number' && Math.abs(value) < SMALLEST_TIMESTAMP) {
    return '';
  } else {
    const instant = toInstant(value);
    if (instant === null) return '';
    month = partsOf(instant).month;
  }
  const name = MONTHS[month - 1];
  return style === 'short' ? name.slice(0, 3) : name;
}
