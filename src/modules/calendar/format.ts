/**
 * The words the calendar screens show for a moment: the time of a row, the "when" of the sheet and the sentence a screen reader
 * hears. All of it is Maldives time (`@/features/datetime`).
 */
import { diffDays, formatDate, formatRange, formatTime, minuteOfDay, toEpochMs } from '@/features/datetime';

import { swatchFor } from './colors';
import { firstDayOf, lastDayOf } from './month';
import type { CalendarEntry } from './types';

/** How many days an entry covers (1 for a single day). */
export function dayCount(entry: CalendarEntry): number {
  const first = firstDayOf(entry);
  return first === '' ? 0 : diffDays(first, lastDayOf(entry)) + 1;
}

/** True for an entry that fills its days: it starts at 00:00 and ends at 23:59 or later (or at midnight, when that is a later day). */
export function isWholeDays(entry: CalendarEntry): boolean {
  if (minuteOfDay(entry.starts_at) !== 0) return false;
  const end = minuteOfDay(entry.ends_at);
  return end >= 23 * 60 + 59 || (end === 0 && toEpochMs(entry.ends_at) > toEpochMs(entry.starts_at));
}

/**
 * What a row of a day shows for the time. A single-day entry says "09:00 to 11:00", "09:00" (no length) or "All day". One that
 * runs over several days says "From 09:00" on its first day, "Until 11:00" on its last and "All day" in between.
 */
export function rowTime(entry: CalendarEntry, day: string): string {
  if (isWholeDays(entry)) return 'All day';
  const start = formatTime(entry.starts_at);
  const end = formatTime(entry.ends_at);
  if (start === '') return '';
  const first = firstDayOf(entry);
  const last = lastDayOf(entry);
  if (first === last) return end === '' || end === start ? start : `${start} to ${end}`;
  if (day === first) return `From ${start}`;
  if (day === last) return `Until ${end}`;
  return 'All day';
}

/**
 * When the entry is, for the sheet: "Sun 22 Nov 2026, 09:00 to 11:00", "Sun 22 Nov 2026, all day",
 * "Sun 22 Nov, 09:00 to Tue 24 Nov, 11:00", "Sun 22 Nov to Tue 24 Nov, all day".
 */
export function whenText(entry: CalendarEntry): string {
  const first = firstDayOf(entry);
  if (first === '') return '';
  const last = lastDayOf(entry);
  if (isWholeDays(entry)) return first === last ? `${formatDate(first)}, all day` : `${formatRange(first, last)}, all day`;
  if (first === last) {
    const time = rowTime(entry, first);
    return `${formatDate(first)}, ${time}`;
  }
  return formatRange(entry.starts_at, entry.ends_at);
}

/** What a row and the sheet call an entry the website saved with a blank title. */
export const NO_TITLE = '(No title)';

/** The title to show: the entry's own, or "(No title)" when it is blank. */
export function titleOf(entry: Pick<CalendarEntry, 'title'>): string {
  return entry.title.trim() === '' ? NO_TITLE : entry.title;
}

/** What a screen reader says for a row: the title, when, where, and the colour (the bar is no use to someone who cannot see it). */
export function spokenRow(entry: CalendarEntry, day: string): string {
  const parts = [titleOf(entry), rowTime(entry, day)];
  if (entry.location) parts.push(entry.location);
  const swatch = swatchFor(entry.color);
  if (swatch) parts.push(`${swatch.name} colour`);
  return parts.filter((part) => part !== '').join(', ');
}
