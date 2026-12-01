/**
 * Small pure date helpers of the Employees module. Dates travel as ISO `YYYY-MM-DD` (master plan section 5.3); the
 * person types and reads `DD-MM-YYYY`. "Today" is the Maldives day (UTC+5, no daylight saving), never the phone's own
 * zone, so a person near midnight sees the same "13 years ago" and "expires in N days" as the server does.
 */

const MS_PER_DAY = 86_400_000;
const MALDIVES_OFFSET_MS = 5 * 60 * 60 * 1000;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number, size: number): string {
  return String(value).padStart(size, '0');
}

/** True for a real calendar date written as `YYYY-MM-DD` (2026-02-30 is not). */
export function isIsoDate(text: unknown): text is string {
  if (typeof text !== 'string') return false;
  const match = ISO_DATE.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

/** The Maldives calendar day of a moment (epoch milliseconds), as `YYYY-MM-DD`. Default: now. */
export function maldivesToday(now: number = Date.now()): string {
  const shifted = new Date(now + MALDIVES_OFFSET_MS);
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1, 2)}-${pad(shifted.getUTCDate(), 2)}`;
}

/** Whole days from `from` to `to` (both ISO dates). Negative when `to` is earlier. `null` when either is not a date. */
export function daysBetween(from: string, to: string): number | null {
  if (!isIsoDate(from) || !isIsoDate(to)) return null;
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / MS_PER_DAY);
}

/**
 * The latest birth date that is at least `years` years old on `today`: the same month and day, `years` years back.
 * (29 February becomes the text `…-02-29` of a year that has none; comparing ISO texts still gives the right answer.)
 */
export function latestBirthDate(today: string, years: number): string {
  return `${pad(Number(today.slice(0, 4)) - years, 4)}${today.slice(4)}`;
}

/** Age in whole years on `today`, or null when either date is not a date. */
export function ageOn(birth: string, today: string): number | null {
  if (!isIsoDate(birth) || !isIsoDate(today)) return null;
  let age = Number(today.slice(0, 4)) - Number(birth.slice(0, 4));
  if (today.slice(5) < birth.slice(5)) age -= 1;
  return age;
}

/** `2026-11-23` to `23-11-2026`. Anything that is not an ISO date is returned as it is (partial typing stays visible). */
export function isoToDisplay(value: string): string {
  if (!isIsoDate(value)) return value;
  return `${value.slice(8, 10)}-${value.slice(5, 7)}-${value.slice(0, 4)}`;
}

/**
 * What the date input shows for what was typed: digits only, at most eight, with a hyphen after the day and the month.
 * The hyphen appears only when the next digit is typed, so Backspace never gets stuck behind an automatic one.
 */
export function maskDateInput(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  let out = digits.slice(0, 2);
  if (digits.length > 2) out += `-${digits.slice(2, 4)}`;
  if (digits.length > 4) out += `-${digits.slice(4, 8)}`;
  return out;
}

/**
 * What a typed `DD-MM-YYYY` text means to the form: the ISO date when it is a complete, real date, an empty string for
 * no text, and the masked text itself while it is unfinished or impossible (the form's rules then say what is wrong).
 */
export function displayToValue(text: string): string {
  const masked = maskDateInput(text);
  if (masked === '') return '';
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(masked);
  if (!match) return masked;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return isIsoDate(iso) ? iso : masked;
}

export type ExpiryState =
  /** The date has passed. */
  | { kind: 'expired'; days: number }
  /** Within the warning window (today included). */
  | { kind: 'soon'; days: number }
  | { kind: 'ok'; days: number }
  | { kind: 'none' };

/** Days of warning before a passport or work permit runs out (plan: within 30 days). */
export const EXPIRY_WARNING_DAYS = 30;

/** Where an expiry date stands on `today`. A missing or unreadable date is `none`. */
export function expiryState(expiry: string | null | undefined, today: string): ExpiryState {
  if (!expiry) return { kind: 'none' };
  const days = daysBetween(today, expiry);
  if (days === null) return { kind: 'none' };
  if (days < 0) return { kind: 'expired', days: -days };
  if (days <= EXPIRY_WARNING_DAYS) return { kind: 'soon', days };
  return { kind: 'ok', days };
}

/** "Expires today", "Expires in 1 day", "Expires in 12 days". */
export function expiresInWords(days: number): string {
  if (days <= 0) return 'Expires today';
  return days === 1 ? 'Expires in 1 day' : `Expires in ${days} days`;
}

/** The ISO date `days` days after (or, negative, before) `iso`. An input that is not a date comes back as it is. */
export function addDays(iso: string, days: number): string {
  if (!isIsoDate(iso)) return iso;
  const moved = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) + days));
  return `${pad(moved.getUTCFullYear(), 4)}-${pad(moved.getUTCMonth() + 1, 2)}-${pad(moved.getUTCDate(), 2)}`;
}
