/**
 * The calendar arithmetic of the activities screen: which days a visible month grid asks the server for, which days each
 * activity covers, the dots under the days, and the activities of one day in the order the day list shows them.
 *
 * Everything is on the resort's wall clock (`@/features/datetime`), so the phone's own zone never matters. Days are
 * `YYYY-MM-DD` texts and compare as text.
 */
import { addDays, diffDays, fromYmd, minuteOfDay, monthMatrix, toEpochMs, ymd, type DayMark } from '@/features/datetime';

import type { Activity } from './types';

/** The week the grid starts on: Monday, as `MonthGrid`'s own default. */
export const WEEK_STARTS_ON = 1;

/** The longest range the server answers (62 days from `from` to `to`). A grid is 42 days, so it always fits. */
export const MAX_RANGE_DAYS = 62;

/** The most days one activity is walked over when the dots are counted: a guard against a record that spans years. */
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
 * The days a month grid shows, first to last (42 of them, Monday first, with the tail of the month before and the head of
 * the next). Null for a month text that is not one. This is the range the server is asked for, so the dots of the
 * neighbouring days are right too.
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

/** The first day an activity covers: the Maldives day of its start. Empty text for an unreadable start. */
export function firstDayOf(activity: Pick<Activity, 'start_at'>): string {
  return ymd(activity.start_at);
}

/**
 * The last day an activity covers. An all-day activity ends at 23:59:59 of its last day, so that is `end_at`'s own date. A
 * timed one ends on the day of its end, except that an end at exactly midnight belongs to the day before (a party until
 * 00:00 does not run into the next day). No end, or an end before the start, means the first day alone.
 */
export function lastDayOf(activity: Pick<Activity, 'start_at' | 'end_at' | 'is_all_day'>): string {
  const first = firstDayOf(activity);
  if (first === '' || !activity.end_at) return first;
  let last = ymd(activity.end_at);
  if (last === '' || last <= first) return first;
  if (!activity.is_all_day && minuteOfDay(activity.end_at) === 0 && toEpochMs(activity.end_at) > toEpochMs(activity.start_at)) {
    last = ymd(addDays(last, -1));
  }
  return last < first ? first : last;
}

/** True when the activity covers the day, whether it starts, ends or runs through it. */
export function coversDay(activity: Activity, day: string): boolean {
  const first = firstDayOf(activity);
  if (first === '') return false;
  return day >= first && day <= lastDayOf(activity);
}

/** How many days an activity covers (1 for a single day). */
export function dayCount(activity: Activity): number {
  const first = firstDayOf(activity);
  return first === '' ? 0 : diffDays(first, lastDayOf(activity)) + 1;
}

/**
 * The dots of a month grid: for each day the number of activities that cover it. A multi-day activity marks every day it
 * covers. `range` keeps the work to the days the grid shows (a very long activity is not walked day by day beyond it).
 */
export function marksFor(activities: readonly Activity[], range?: DayRange): Record<string, DayMark> {
  const marks: Record<string, DayMark> = {};
  for (const activity of activities) {
    let day = firstDayOf(activity);
    if (day === '') continue;
    const last = lastDayOf(activity);
    if (range) {
      if (last < range.from || day > range.to) continue;
      if (day < range.from) day = range.from;
    }
    const end = range && last > range.to ? range.to : last;
    for (let guard = 0; day <= end && guard < MAX_COVERED_DAYS; guard += 1) {
      const mark = marks[day];
      if (mark) mark.count = (mark.count ?? 0) + 1;
      else marks[day] = { count: 1 };
      day = ymd(addDays(day, 1));
    }
  }
  return marks;
}

/** All-day first, then by start, then by id. The order of a day list and of the Today tab. */
export function compareForDay(a: Activity, b: Activity): number {
  if (a.is_all_day !== b.is_all_day) return a.is_all_day ? -1 : 1;
  const start = toEpochMs(a.start_at) - toEpochMs(b.start_at);
  return start !== 0 ? start : a.id - b.id;
}

/** The activities in the order of a day list, without changing the array given. */
export function sortForDay(activities: readonly Activity[]): Activity[] {
  return [...activities].sort(compareForDay);
}

/** The activities that cover a day, in the order of a day list. */
export function activitiesOn(activities: readonly Activity[], day: string): Activity[] {
  return sortForDay(activities.filter((activity) => coversDay(activity, day)));
}
