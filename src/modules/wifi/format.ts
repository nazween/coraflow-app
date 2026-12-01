/**
 * The words of the WiFi screen that are worked out from numbers and dates, in plain English and Maldives time (src/lib/format).
 * Pure functions, so every sentence is tested without a screen.
 */
import { MALDIVES_TIME_ZONE, formatDate, formatTime } from '@/lib/format';

import type { IconName } from '@/ui';

/** MALDIVES_TIME_ZONE has no daylight saving: always UTC+5. Used only to say which weekday and day a moment falls on. */
const MALDIVES_OFFSET_MS = 5 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** The zone every date here is shown in. Re-exported so a test can say what it expects. */
export const WIFI_TIME_ZONE = MALDIVES_TIME_ZONE;

export function plural(count: number, one: string, many: string = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function instantOf(iso: string | null | undefined): number | null {
  if (typeof iso !== 'string' || iso.trim() === '') return null;
  const value = Date.parse(iso);
  return Number.isNaN(value) ? null : value;
}

/** The Maldives calendar day of a moment, as a whole number. */
function dayNumber(instant: number): number {
  return Math.floor((instant + MALDIVES_OFFSET_MS) / DAY_MS);
}

/** "Changed just now", "Changed 12 min ago", "Changed 3 hours ago", "Changed 3 days ago", then "Changed on 12 Nov". '' without a date. */
export function changedAgo(rotatedAt: string | null | undefined, now: number = Date.now()): string {
  const instant = instantOf(rotatedAt);
  if (instant === null) return '';
  const elapsed = now - instant;
  if (elapsed < MINUTE_MS) return 'Changed just now';
  if (elapsed < HOUR_MS) return `Changed ${Math.floor(elapsed / MINUTE_MS)} min ago`;
  if (elapsed < DAY_MS) return `Changed ${plural(Math.floor(elapsed / HOUR_MS), 'hour')} ago`;
  const days = Math.floor(elapsed / DAY_MS);
  if (days < 14) return `Changed ${plural(days, 'day')} ago`;
  return `Changed on ${formatDate(instant, { year: 'auto', now })}`;
}

/** "3 resets left today". */
export function resetsLeft(left: number): string {
  return `${plural(Math.max(0, left), 'reset')} left today`;
}

/** The line under the code: "Changed 3 days ago · 3 resets left today". Either part is left out when it is not known. */
export function metaLine(rotatedAt: string | null | undefined, left: number | null, now: number = Date.now()): string {
  return [changedAgo(rotatedAt, now), left === null ? '' : resetsLeft(left)].filter((part) => part !== '').join(' · ');
}

/** "4 minutes" style wait for a rate limit: "1 min", "45 min", "5 h", "5 h 20 min". Always at least a minute. */
export function waitText(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * When a session started, as a row shows it: the time on the same day ("07:12"), the weekday and time within a week
 * ("Sat 08:40"), else the date and time ("12 Nov, 08:40"). '' without a date.
 */
export function sinceText(iso: string | null | undefined, now: number = Date.now()): string {
  const instant = instantOf(iso);
  if (instant === null) return '';
  const time = formatTime(instant);
  const daysAgo = dayNumber(now) - dayNumber(instant);
  if (daysAgo <= 0) return time;
  if (daysAgo < 7) return `${WEEKDAYS[new Date(instant + MALDIVES_OFFSET_MS).getUTCDay()]} ${time}`;
  return `${formatDate(instant, { year: 'auto', now })}, ${time}`;
}

/** "since 07:12" for today, "since Sat 08:40" later. */
export function sinceSentence(iso: string | null | undefined, now: number = Date.now()): string {
  const text = sinceText(iso, now);
  return text === '' ? '' : `Since ${text}`;
}

/** "sent today 09:46", "sent Sat 08:40", "sent 12 Nov, 08:40". '' without a date. */
export function sentText(iso: string | null | undefined, now: number = Date.now()): string {
  const instant = instantOf(iso);
  if (instant === null) return '';
  const text = sinceText(iso, now);
  return dayNumber(now) - dayNumber(instant) <= 0 ? `sent today ${text}` : `sent ${text}`;
}

/** The subtitle of a device row: "Since 07:12 · …9C:21:7F". */
export function deviceSubtitle(since: string | null, macTail: string | null, now: number = Date.now()): string {
  return [sinceSentence(since, now), macTail ?? ''].filter((part) => part !== '').join(' · ');
}

/** "2 of 2 in use". */
export function slotsText(used: number, limit: number): string {
  return `${used} of ${limit} in use`;
}

/** What a screen reader says for the pips: "2 of 2 device slots in use". */
export function slotsLabel(used: number, limit: number): string {
  return `${used} of ${limit} device slots in use`;
}

/** "Your code works on 2 devices". */
export function worksOnText(limit: number): string {
  return `Your code works on ${plural(limit, 'device')}`;
}

/** What a screen reader says for the code: "Your WiFi code: coral moon 4 7, typed as one word". Digits are read one by one. */
export function spokenCode(parts: readonly string[]): string {
  const words = parts.map((part) => (/^\d+$/.test(part) ? part.split('').join(' ') : part)).join(' ');
  return `Your WiFi code: ${words}, typed as one word`;
}

/** The phone or tablet glyph for a device, guessed from its name (the server does not say which it is). */
export function deviceIcon(name: string): IconName {
  return /\b(ipad|tablet|tab)\b|galaxy tab/i.test(name) ? 'tablet' : 'phone';
}

/** The small "Updated" label of the Devices heading. */
export function updatedLabel(updatedAt: number | null, fetching: boolean, now: number = Date.now()): string {
  if (fetching) return 'Updating…';
  if (updatedAt === null || updatedAt <= 0) return 'Update';
  const elapsed = now - updatedAt;
  if (elapsed < MINUTE_MS) return 'Just now';
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)} min ago`;
  return `${plural(Math.floor(elapsed / HOUR_MS), 'hour')} ago`;
}
