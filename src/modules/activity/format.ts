/**
 * The words the activity screens show for a moment: the time of a row, the "when" of the detail and the sentence a screen
 * reader hears. All of it is Maldives time (`@/features/datetime`).
 */
import { formatDate, formatDay, formatRange, formatTime, ymd } from '@/features/datetime';

import { dayCount, firstDayOf, lastDayOf } from './month';
import type { Activity } from './types';

/** What a row of a day shows for the time: "All day", "09:00 to 11:00" or "09:00". */
export function rowTime(activity: Activity): string {
  if (activity.is_all_day) return 'All day';
  const start = formatTime(activity.start_at);
  if (start === '') return '';
  const end = activity.end_at ? formatTime(activity.end_at) : '';
  // An end on another day (an activity moved across midnight) is shown in full by `whenText`; a row stays short.
  if (end === '' || ymd(activity.end_at) !== ymd(activity.start_at) || end === start) return start;
  return `${start} to ${end}`;
}

/**
 * When the activity is, for the detail screen: "Sun 22 Nov 2026, all day", "Sun 22 Nov to Tue 24 Nov, all day",
 * "Sun 22 Nov 2026, 09:00 to 11:00", "Sun 22 Nov, 22:00 to Mon 23 Nov, 02:00".
 */
export function whenText(activity: Activity): string {
  const first = firstDayOf(activity);
  if (first === '') return '';
  if (activity.is_all_day) {
    const last = lastDayOf(activity);
    return dayCount(activity) > 1 ? `${formatRange(first, last)}, all day` : `${formatDate(first)}, all day`;
  }
  if (!activity.end_at || ymd(activity.end_at) === first) return `${formatDate(first)}, ${rowTime(activity)}`;
  return formatRange(activity.start_at, activity.end_at);
}

/** The short day of the activity for a subtitle: "Sun 22 Nov". */
export function dayText(activity: Activity): string {
  return formatDay(firstDayOf(activity));
}

/** What a screen reader says for a row: the title, when, where. */
export function spokenRow(activity: Activity, withDay = false): string {
  const parts = [activity.title, withDay ? `${dayText(activity)}, ${rowTime(activity)}` : rowTime(activity)];
  if (activity.location) parts.push(activity.location);
  if (activity.track_attendance) parts.push('Attendance is tracked');
  return parts.filter((part) => part !== '').join(', ');
}
