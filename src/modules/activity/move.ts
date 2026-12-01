/**
 * Moving an activity (ACT-07): what to send for "this activity, on that day" (a drop on the month grid) and for "this
 * activity, starting then" (the "Move to..." sheet), and what the activity looks like before the server has answered.
 *
 * The server's rule (`POST /activities/{id}/move`, wave B plan 3.5):
 *  - all day: `start` and `end` only count by their day; `end` is the LAST day, inclusive. No `end` is a single day.
 *  - timed: `start` and `end` are stored as sent, and no `end` means no end.
 * A move keeps the length of the activity: the same number of days for an all-day one, the same duration for a timed one.
 * Maldives time has no daylight saving, so a duration is the same on any day.
 */
import {
  MVT_OFFSET,
  addDays,
  diffDays,
  fromEpochMs,
  fromYmd,
  toEpochMs,
  toIso,
  toMvt,
  ymd,
} from '@/features/datetime';

import { firstDayOf, lastDayOf } from './month';
import type { Activity, MoveBody } from './types';

function startOfDay(day: string): string {
  return `${day}T00:00:00${MVT_OFFSET}`;
}

/** True when the activity starts at the moment given (a timed one) or on the day given (an all-day one): moving it there changes nothing. */
export function isSameSpot(activity: Activity, target: string): boolean {
  return activity.is_all_day ? firstDayOf(activity) === ymd(target) : toEpochMs(activity.start_at) === toEpochMs(target);
}

/**
 * The body that puts the activity on `day` (`YYYY-MM-DD`) and keeps its times. An all-day activity keeps its number of days
 * (`end` is the new last day); a timed one keeps its time of day and its duration. Null for a day that is not a day.
 */
export function moveToDay(activity: Activity, day: string): MoveBody | null {
  const target = fromYmd(day);
  const first = firstDayOf(activity);
  if (!target || first === '') return null;

  if (activity.is_all_day) {
    const shift = diffDays(first, day);
    return { start: startOfDay(day), end: startOfDay(ymd(addDays(lastDayOf(activity), shift))), all_day: true };
  }

  const start = toMvt(activity.start_at);
  if (!start) return null;
  return moveToMoment(activity, toIso({ ...target, hh: start.hh, mm: start.mm, ss: start.ss }));
}

/**
 * The body that starts the activity at `start` (an ISO moment) and keeps its length. For an all-day activity only the day
 * of `start` counts. Null when `start` is not a moment.
 */
export function moveToMoment(activity: Activity, start: string): MoveBody | null {
  const target = toMvt(start);
  if (!target) return null;

  if (activity.is_all_day) return moveToDay(activity, ymd(start));

  const body: MoveBody = { start: toIso(target), all_day: false };
  if (activity.end_at) {
    const length = toEpochMs(activity.end_at) - toEpochMs(activity.start_at);
    const end = fromEpochMs(toEpochMs(target) + Math.max(0, length));
    if (end) body.end = toIso(end);
  }
  return body;
}

/** The activity as a move leaves it, to show before the server answers. */
export function movedActivity(activity: Activity, body: MoveBody): Activity {
  if (body.all_day) {
    const first = ymd(body.start);
    const last = ymd(body.end ?? body.start);
    return {
      ...activity,
      is_all_day: true,
      start_at: startOfDay(first),
      end_at: `${last < first ? first : last}T23:59:59${MVT_OFFSET}`,
    };
  }
  return { ...activity, is_all_day: false, start_at: body.start, end_at: body.end ?? null };
}
