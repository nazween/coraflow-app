/**
 * Small pure date helpers of the Careers module. Dates travel as ISO `YYYY-MM-DD` (master plan section 5.3); the person
 * types and reads `DD-MM-YYYY`. "Today" is the Maldives day (UTC+5, no daylight saving), never the phone's own zone.
 *
 * The UI kit has no date picker, so the job form types its two dates through a masked field (`components/DateField`),
 * which is built on these helpers.
 */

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
