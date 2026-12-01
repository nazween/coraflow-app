/**
 * Dates of the board. Every date of food safety is the resort's wall clock (Indian/Maldives, a fixed UTC+05:00): `Y-m-d` for a
 * day, `Y-m` for a month, `HH:MM` for a time, and `22 Nov 10:40` (history) or `Y-m-d H:i:s` (a verified time) as display text.
 * The server's answers are not converted (wave-C.md section 2.4), so the app reads them here, with the date kit of Wave B.
 */
import { addDays, compareDays, formatDay, formatMonth, isValidYmd, startOfMonth, startOfWeek, todayYmd, ymd } from '@/features/datetime';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The day `delta` days after (or before) `date`. A text that is not a day is returned as it is. */
export function stepDay(date: string, delta: number): string {
  return isValidYmd(date) ? ymd(addDays(date, delta)) : date;
}

/** `date` or `today`, whichever is earlier: the board never looks beyond today. A text that is not a day becomes today. */
export function clampToToday(date: string, today: string): string {
  if (!isValidYmd(date)) return today;
  return compareDays(date, today) > 0 ? today : date;
}

/** "Today", "Yesterday" or "Sun 22 Nov". */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today';
  if (isValidYmd(today) && date === ymd(addDays(today, -1))) return 'Yesterday';
  return formatDay(date) || date;
}

/**
 * The period a day belongs to for a form: the day itself for `day` and `service`, the Monday of its week for `week`, the first
 * of its month for `month` (the server's `canonical`). A tile's own `date` is already this; a line's board day is not.
 */
export function periodStart(cadence: string, date: string): string {
  if (!isValidYmd(date)) return date;
  if (cadence === 'week') return ymd(startOfWeek(date));
  if (cadence === 'month') return ymd(startOfMonth(date));
  return date;
}

/** The title of a tile's period: "Week of Mon 16 Nov", "November 2026" or "Sun 22 Nov". */
export function periodLabel(cadence: string, date: string): string {
  if (cadence === 'week') return `Week of ${formatDay(date) || date}`;
  if (cadence === 'month') return formatMonth(date) || date;
  return formatDay(date) || date;
}

/** `Y-m` of a day. */
export function monthOf(date: string): string {
  return isValidYmd(date) ? date.slice(0, 7) : todayYmd().slice(0, 7);
}

/** The first day of a `Y-m` month, for the sheet's month title. */
export function monthName(month: string): string {
  return formatMonth(`${month}-01`) || month;
}

/** The time of day of a text such as "14:05" or "14:05:30" as "14:05". Anything else is returned as it is. */
export function clock(time: string | null | undefined): string {
  if (!time) return '';
  const match = /^(\d{2}:\d{2})(?::\d{2})?$/.exec(time.trim());
  return match ? match[1] : time;
}

/**
 * A moment the server wrote as display text: "22 Nov 10:40" stays as it is, "2026-11-22 10:40:11" becomes "22 Nov 10:40", an ISO
 * text with a "T" too. Anything else is returned as it is, so a sentence the server made up is never lost.
 */
export function wallText(text: string | null | undefined): string {
  if (!text) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(text.trim());
  if (!match) return text;
  const month = SHORT_MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[4]}:${match[5]}` : text;
}
