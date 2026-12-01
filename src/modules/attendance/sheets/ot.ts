/**
 * Overtime, worked out the way the server works it out, so that the phone shows the same hours before the server answers.
 *
 * This mirrors `AttendanceSheetBuilder::otMinutes` and `parseHoursMinutes`, and the page's own `clock`, `asTime` and `asHours`
 * (resources/views/attendance_sheets/show.blade.php). The server's value wins after the save; these functions only have to agree
 * with it on what a person types.
 *
 *   - OT between two times crosses midnight: 22:00 to 02:00 is 4:00. The same time twice is no overtime.
 *   - OT hours that are typed ("h:mm", hours up to 23) win over the two times. Typed zero is no overtime.
 */

/** A 24-hour time as the server accepts it. */
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const OT_HOURS_MESSAGE = 'Use hours:minutes like 1:15 (up to 23:59).';

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** Overtime in whole minutes between two "HH:MM" times, crossing midnight; null when a time is missing or the two are equal. */
export function otMinutes(start: string | null | undefined, end: string | null | undefined): number | null {
  if (typeof start !== 'string' || typeof end !== 'string') return null;
  if (!TIME_PATTERN.test(start) || !TIME_PATTERN.test(end)) return null;
  const diff = (toMinutes(end) - toMinutes(start) + 1440) % 1440;
  return diff === 0 ? null : diff;
}

/** "h:mm" to whole minutes; null when empty or not a valid h:mm (hours 0 to 23, minutes 00 to 59). */
export function parseHoursMinutes(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec((value ?? '').trim());
  if (!match || Number(match[1]) > 23) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Minutes as "h:mm" ("2:05"); an empty text for none or zero, as the server's own formatting. */
export function formatHoursMinutes(minutes: number | null | undefined): string {
  if (!minutes) return '';
  return `${Math.floor(minutes / 60)}:${pad2(minutes % 60)}`;
}

/** The overtime the two times work out to, as "h:mm", or an empty text. */
export function autoOtHours(start: string | null | undefined, end: string | null | undefined): string {
  return formatHoursMinutes(otMinutes(start, end));
}

/** The minutes the server stores for a work day: typed hours win over the two times; zero is none. */
export function effectiveOtMinutes(
  otHours: string | null | undefined,
  start: string | null | undefined,
  end: string | null | undefined,
): number | null {
  const typed = parseHoursMinutes(otHours);
  const minutes = typed ?? otMinutes(start, end);
  return minutes ? minutes : null;
}

/** What a person types, read like the page reads it: "930", "0930", "9.30" and "9:30" all mean 9:30. Null when it is none of those. */
function clock(value: string): [number, number] | null {
  const text = value.trim();
  const parts = /^(\d{1,2})[:.](\d{2})$/.exec(text);
  if (parts) return [Number(parts[1]), Number(parts[2])];
  if (/^\d{1,4}$/.test(text)) {
    return text.length <= 2 ? [Number(text), 0] : [Number(text.slice(0, -2)), Number(text.slice(-2))];
  }
  return null;
}

/** A typed time as "HH:MM" when it can be read as one; otherwise the text as typed, for the server to refuse. */
export function asTime(value: string): string {
  const c = clock(value);
  return c && c[0] < 24 && c[1] < 60 ? `${pad2(c[0])}:${pad2(c[1])}` : value.trim();
}

/**
 * Typed overtime hours as "h:mm" ("130" is 1:30); an empty text for zero or nothing; the text as typed when it cannot be read, so a
 * screen can say what is wrong with it (`isOtHoursValid`).
 */
export function asHours(value: string): string {
  const c = clock(value);
  if (!c || c[0] > 23 || c[1] > 59) return value.trim();
  return c[0] || c[1] ? `${c[0]}:${pad2(c[1])}` : '';
}

/** Overtime hours that are empty, or that the server will read as "h:mm". */
export function isOtHoursValid(value: string): boolean {
  const text = value.trim();
  return text === '' || parseHoursMinutes(asHours(text)) !== null || asHours(text) === '';
}
