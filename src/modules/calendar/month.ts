/**
 * The calendar arithmetic of the Calendar screen: which days a visible month grid asks the server for, which days each entry
 * covers, the dots under the days and the entries of one day in the order the day list shows them.
 *
 * Everything is on the resort's wall clock (`@/features/datetime`), so the phone's own zone never matters. Days are
 * `YYYY-MM-DD` texts and compare as text.
 */
import { addDays, fromYmd, minuteOfDay, monthMatrix, toEpochMs, ymd, type DayMark } from '@/features/datetime';

import { normalizeColor } from './colors';
import type { CalendarEntry } from './types';

/** The week the grid starts on: Monday, as `MonthGrid`'s own default. */
export const WEEK_STARTS_ON = 1;

/** The longest range the server answers (92 days, both ends counted). A grid is 42 days, so it always fits. */
export const MAX_RANGE_DAYS = 92;

/** The most days one entry is walked over when the dots are counted: a guard against a record that spans years. */
const MAX_COVERED_DAYS = 400;

export interface DayRange {
  /** First day, inclusive, `YYYY-MM-DD`. */
  from: string;
  /** Last day, inclusive. */
  to: string;
}

/** `YYYY-MM` of a day, a month text or an ISO moment (its Maldives day). Empty text when it is not one. */
export function monthOf(value: string | null | undefined): string {
  const text = ymd(value);
  return text === '' ? '' : text.slice(0, 7);
}

/** The first of a month, `YYYY-MM-01`, from a `YYYY-MM` or `YYYY-MM-DD` text. Null when it is not one. */
export function firstOfMonth(value: string): string | null {
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value.trim());
  if (!match) return null;
  const day = `${match[1]}-${match[2]}-01`;
  return fromYmd(day) ? day : null;
}

/**
 * The days a month grid shows, first to last (42 of them, Monday first, with the tail of the month before and the head of the
 * next). Null for a month text that is not one. This is the range the server is asked for, so the dots of the neighbouring
 * days are right too.
 */
export function gridRange(month: string): DayRange | null {
  const first = firstOfMonth(month);
  const parts = first ? fromYmd(first) : null;
  if (!parts) return null;
  const cells = monthMatrix(parts.y, parts.m, WEEK_STARTS_ON).flat();
  return { from: cells[0].ymd, to: cells[cells.length - 1].ymd };
}

/** True when `day` is one of the days of the grid of `month`. */
export function inGrid(month: string, day: string): boolean {
  const range = gridRange(month);
  const text = ymd(day);
  return range !== null && text !== '' && text >= range.from && text <= range.to;
}

/** The first day an entry covers: the Maldives day of its start. Empty text for an unreadable start. */
export function firstDayOf(entry: Pick<CalendarEntry, 'starts_at'>): string {
  return ymd(entry.starts_at);
}

/**
 * The last day an entry covers: the day of its end, except that an end at exactly midnight (and after the start) belongs to the
 * day before, so an entry that runs until 00:00 does not spill onto the next day. No readable end, or an end that is not after
 * the start, means the first day alone.
 */
export function lastDayOf(entry: Pick<CalendarEntry, 'starts_at' | 'ends_at'>): string {
  const first = firstDayOf(entry);
  if (first === '') return first;
  let last = ymd(entry.ends_at);
  if (last === '' || last <= first) return first;
  if (minuteOfDay(entry.ends_at) === 0 && toEpochMs(entry.ends_at) > toEpochMs(entry.starts_at)) {
    last = ymd(addDays(last, -1));
  }
  return last < first ? first : last;
}

/** True when the entry covers the day, whether it starts, ends or runs through it. */
export function coversDay(entry: CalendarEntry, day: string): boolean {
  const first = firstDayOf(entry);
  if (first === '') return false;
  return day >= first && day <= lastDayOf(entry);
}

/**
 * The dots of a month grid: for each day the number of entries that cover it and their colours in list order. A multi-day entry
 * marks every day it covers. `range` keeps the work to the days the grid shows (a very long entry is not walked day by day
 * beyond it). The grid draws up to three dots; a screen reader hears the number.
 */
export function marksFor(entries: readonly CalendarEntry[], range?: DayRange): Record<string, DayMark> {
  const marks: Record<string, DayMark> = {};
  for (const entry of entries) {
    let day = firstDayOf(entry);
    if (day === '') continue;
    const last = lastDayOf(entry);
    if (range) {
      if (last < range.from || day > range.to) continue;
      if (day < range.from) day = range.from;
    }
    const end = range && last > range.to ? range.to : last;
    const color = normalizeColor(entry.color);
    for (let guard = 0; day <= end && guard < MAX_COVERED_DAYS; guard += 1) {
      const mark = marks[day];
      if (mark) {
        mark.count = (mark.count ?? 0) + 1;
        mark.colors = [...(mark.colors ?? []), color];
      } else {
        marks[day] = { count: 1, colors: [color] };
      }
      day = ymd(addDays(day, 1));
    }
  }
  return marks;
}

/** By start, then by id. The order of a day list: an entry that began on an earlier day comes first. */
export function compareForDay(a: CalendarEntry, b: CalendarEntry): number {
  const start = toEpochMs(a.starts_at) - toEpochMs(b.starts_at);
  return start !== 0 ? start : a.id - b.id;
}

/** The entries that cover a day, in the order of a day list, without changing the array given. */
export function entriesOn(entries: readonly CalendarEntry[], day: string): CalendarEntry[] {
  return entries.filter((entry) => coversDay(entry, day)).sort(compareForDay);
}
