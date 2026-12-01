/**
 * Periods and months, as plain text and arithmetic in Maldives time.
 *
 * Two kinds of block are used by the operations modules:
 *
 *  - a MONTH is the calendar month, written "2026-11" (service charge, transport, FSMS reports);
 *  - a PERIOD runs from the 21st of one month to the 20th of the next (attendance sheets, the city ledger, TripAdvisor
 *    mentions). It is named after the month whose 20th ends it: the period "2026-12" is 21 Nov 2026 to 20 Dec 2026, so
 *    the 21st of a month and every later day belong to the NEXT month's period.
 *
 * Every value is the text "YYYY-MM". Nothing here reads the phone's own time zone: the Maldives helpers of
 * `@/features/datetime` do the date arithmetic, and `now` is any moment they understand (a Date, epoch milliseconds, parts,
 * an ISO text) or, when left out, the real clock. A test that fakes the clock with `jest.useFakeTimers({now})` therefore
 * controls these functions.
 */
import { MONTHS_LONG, MONTHS_SHORT, addMonths, daysInMonth, diffDays, nowMvt, toMvt, type MvtInput } from '@/features/datetime';

/** The last day of a period, and the first day of the next one is the day after it. */
export const PERIOD_LAST_DAY = 20;
/** The first day of a period, in the month before the one that names it. */
export const PERIOD_FIRST_DAY = PERIOD_LAST_DAY + 1;

const MONTH_TEXT = /^(\d{4})-(0[1-9]|1[0-2])$/;
const EN_DASH = '–';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function ymdText(y: number, m: number, d: number): string {
  return `${pad4(y)}-${pad2(m)}-${pad2(d)}`;
}

// ------------------------------------------------------------------------------------------------ months

/** Whether a value is a month text, "2026-11": four digits, a dash, 01 to 12. */
export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && MONTH_TEXT.test(value);
}

/** The year and month (1 to 12) of "2026-11", or null for anything else. */
export function parseMonthKey(value: unknown): { y: number; m: number } | null {
  if (typeof value !== 'string') return null;
  const match = MONTH_TEXT.exec(value);
  return match ? { y: Number(match[1]), m: Number(match[2]) } : null;
}

function needMonth(value: unknown): { y: number; m: number } {
  const parts = parseMonthKey(value);
  if (!parts) throw new RangeError(`Not a month ("YYYY-MM"): ${String(value)}`);
  return parts;
}

/** The text of a year and a month (1 to 12): (2026, 3) is "2026-03". */
export function monthKey(y: number, m: number): string {
  return `${pad4(y)}-${pad2(m)}`;
}

/** The calendar month of a moment in Maldives time, "2026-11". Default: now. Throws a RangeError for a bad moment. */
export function currentMonth(now?: MvtInput): string {
  const parts = now === undefined ? nowMvt() : toMvt(now);
  if (!parts) throw new RangeError(`Not a date or time: ${String(now)}`);
  return monthKey(parts.y, parts.m);
}

/** The month `delta` months later (earlier when negative): ("2026-12", 1) is "2027-01". */
export function shiftMonth(month: string, delta: number): string {
  const { y, m } = needMonth(month);
  const moved = addMonths({ y, m, d: 1 }, delta);
  return monthKey(moved.y, moved.m);
}

/** Negative when `a` is the earlier month, positive when later, 0 when they are the same. Both must be months. */
export function compareMonths(a: string, b: string): number {
  const x = needMonth(a);
  const y = needMonth(b);
  return Math.sign(x.y * 12 + x.m - (y.y * 12 + y.m));
}

/** "November 2026", or "" when the text is not a month. */
export function monthLabel(month: string): string {
  const parts = parseMonthKey(month);
  return parts ? `${MONTHS_LONG[parts.m - 1]} ${parts.y}` : '';
}

/** The first and last day of a month as "YYYY-MM-DD": ("2028-02") is 2028-02-01 and 2028-02-29. Throws for a bad month. */
export function monthBounds(month: string): { start: string; end: string } {
  const { y, m } = needMonth(month);
  return { start: ymdText(y, m, 1), end: ymdText(y, m, daysInMonth(y, m)) };
}

// ------------------------------------------------------------------------------------------------ periods

/**
 * The period a moment falls in, named by the month whose 20th ends it. Up to and including the 20th of a month it is that
 * month ("2026-11-20" is "2026-11"); from the 21st it is the next one ("2026-11-21" is "2026-12", "2026-12-21" is
 * "2027-01"). Default: now, in Maldives time.
 */
export function currentPeriodMonth(now?: MvtInput): string {
  const parts = now === undefined ? nowMvt() : toMvt(now);
  if (!parts) throw new RangeError(`Not a date or time: ${String(now)}`);
  const month = monthKey(parts.y, parts.m);
  return parts.d >= PERIOD_FIRST_DAY ? shiftMonth(month, 1) : month;
}

/** The same as `currentPeriodMonth`, for a day that is not "now": the period that holds the day. */
export function periodOf(day: MvtInput): string {
  return currentPeriodMonth(day);
}

/**
 * The first and last day of a period as "YYYY-MM-DD": ("2026-12") is 2026-11-21 and 2026-12-20, and ("2027-01") crosses the
 * year end with 2026-12-21 and 2027-01-20. Throws a RangeError for a text that is not a month.
 */
export function periodBounds(month: string): { start: string; end: string } {
  const { y, m } = needMonth(month);
  const before = addMonths({ y, m, d: 1 }, -1);
  return { start: ymdText(before.y, before.m, PERIOD_FIRST_DAY), end: ymdText(y, m, PERIOD_LAST_DAY) };
}

/**
 * The words for a period: "21 Nov – 20 Dec" (an en dash with a space either side). With `{year: true}` both ends carry
 * their year: "21 Dec 2026 – 20 Jan 2027". Returns "" when the text is not a month.
 */
export function periodLabel(month: string, options: { year?: boolean } = {}): string {
  const parts = parseMonthKey(month);
  if (!parts) return '';
  const before = addMonths({ y: parts.y, m: parts.m, d: 1 }, -1);
  const start = `${PERIOD_FIRST_DAY} ${MONTHS_SHORT[before.m - 1]}`;
  const end = `${PERIOD_LAST_DAY} ${MONTHS_SHORT[parts.m - 1]}`;
  return options.year ? `${start} ${before.y} ${EN_DASH} ${end} ${parts.y}` : `${start} ${EN_DASH} ${end}`;
}

/** How many days a period has, counting both ends: "2026-12" is 30 (21 to 30 Nov and 1 to 20 Dec), "2028-03" is 29. */
export function daysInPeriod(month: string): number {
  const { start, end } = periodBounds(month);
  return diffDays(start, end) + 1;
}

/**
 * Which day of its period a moment is, counting from 1 on the 21st: the 22nd of November 2026 is day 2 of the period
 * "2026-12". Default: now. Pass `month` to count within a period other than the one the moment is in; the answer is then
 * below 1 before that period and above its length after it.
 */
export function dayOfPeriod(now?: MvtInput, month?: string): number {
  const parts = now === undefined ? nowMvt() : toMvt(now);
  if (!parts) throw new RangeError(`Not a date or time: ${String(now)}`);
  const { start } = periodBounds(month ?? currentPeriodMonth(parts));
  return diffDays(start, { y: parts.y, m: parts.m, d: parts.d }) + 1;
}

/** The period `delta` periods later (earlier when negative). The same step as `shiftMonth`: periods are named by months. */
export function shiftPeriod(month: string, delta: number): string {
  return shiftMonth(month, delta);
}

/** Whether `month` names the period that `now` (default: the real clock) is in. */
export function isCurrentPeriod(month: string, now?: MvtInput): boolean {
  return month === currentPeriodMonth(now);
}

/**
 * The small line under a period's label: "This period · day 2 of 30" for the running period, "Closed" for an earlier one and
 * "Not started" for a later one. It is the wording of the city-ledger mockup (ADDITIONS.md, section 6.3).
 */
export function periodCaption(month: string, now?: MvtInput): string {
  if (!isMonthKey(month)) return '';
  const running = currentPeriodMonth(now);
  const order = compareMonths(month, running);
  if (order < 0) return 'Closed';
  if (order > 0) return 'Not started';
  return `This period · day ${dayOfPeriod(now, month)} of ${daysInPeriod(month)}`;
}
