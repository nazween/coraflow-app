/**
 * Words and dates for the Guest ID screens. Dates come from the remote system in a format this repository does not know, so
 * every helper falls back to the text as it was sent, and to "—" when there is nothing.
 */
import { addDays, formatDate, formatLong, formatRange, todayYmd, ymd } from '@/features/datetime/mvt';

import { dayOf } from './schemas';

/** What is shown for a value the remote did not send. */
export const MISSING = '—';

/** The stay as one line: "Sun 22 Nov to Wed 25 Nov". Text that is not a date is shown as the remote wrote it. */
export function stayText(arrival: string | null, departure: string | null): string {
  const from = dayOf(arrival);
  const to = dayOf(departure);
  if (from === null && to === null) return MISSING;
  if (from !== null && to !== null) {
    const range = formatRange(from, to);
    return range !== '' ? range : `${from} to ${to}`;
  }
  const one = (from ?? to) as string;
  const pretty = formatDate(one);
  const label = pretty !== '' ? pretty : one;
  return from !== null ? `From ${label}` : `Until ${label}`;
}

/** "Today", "Yesterday", "Tomorrow", or "Sun 22 Nov" for any other day. */
export function dayTitle(date: string, today: string = todayYmd()): string {
  if (date === today) return 'Today';
  if (date === ymd(addDays(today, -1))) return 'Yesterday';
  if (date === ymd(addDays(today, 1))) return 'Tomorrow';
  const pretty = formatDate(date);
  return pretty !== '' ? pretty : date;
}

/** The long form a screen reader says for a day. */
export function dayLong(date: string): string {
  const long = formatLong(date);
  return long !== '' ? long : date;
}

/** "1 guest" or "3 guests". */
export function guestCount(count: number): string {
  return count === 1 ? '1 guest' : `${count} guests`;
}
