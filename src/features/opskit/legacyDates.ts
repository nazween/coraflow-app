/**
 * The old portal's date texts, read and written in Maldives time.
 *
 * The website's gateways (CoraAudit, housekeeping and others) send times as PHP's "Y-m-d H:i:s", for example
 * "2026-11-22 14:05:00", and days as "Y-m-d", for example "2026-11-22". Neither carries an offset. They are taken as the wall
 * clock of the resort, which is Maldives time (a fixed UTC+05:00), unless the answer says it uses another zone: pass its
 * `meta.tz` as `zone` (a name, an offset text such as "+05:00", or an offset in minutes).
 *
 * Everything here goes through the Maldives helpers of `@/features/datetime`, so the result is the same whatever zone the
 * phone is set to. The reading functions give null (and the formatters "") for text they cannot read: a screen shows a dash,
 * it never shows "Invalid Date".
 *
 * Zone names. Only a few names are known: "UTC", "GMT" and "Z" are an offset of 0, and "Indian/Maldives" and "MVT" are
 * +05:00. A zone text that is an offset ("+05:30", "-0300") is used as given. Any other name is taken as Maldives time,
 * which is the one zone the resort's server uses; the result is wrong only if a gateway sent another named zone, and then the
 * offset form above is the way to say it.
 */
import { formatDate, formatDay, formatTime, fromYmd, parseIso, toIso, toMvt, ymd, type MvtInput, type MvtParts } from '@/features/datetime';

/** A zone as a gateway names it: a name, an offset text or an offset in minutes east of UTC. */
export type LegacyZone = number | string | null | undefined;

/** The offset of Maldives time, in minutes east of UTC. */
export const MALDIVES_OFFSET_MINUTES = 300;

const LEGACY = /^(\d{4})-(\d{2})-(\d{2})(?:[ ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;
const OFFSET_TEXT = /^([+-])(\d{2})(?::?(\d{2}))?$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** The offset of a zone in minutes east of UTC. See the zone rules at the top of this file. */
export function zoneOffsetMinutes(zone?: LegacyZone): number {
  if (typeof zone === 'number') {
    return Number.isFinite(zone) && Math.abs(zone) <= 14 * 60 ? Math.round(zone) : MALDIVES_OFFSET_MINUTES;
  }
  if (typeof zone !== 'string') return MALDIVES_OFFSET_MINUTES;
  const text = zone.trim();
  if (/^(utc|gmt|z)$/i.test(text)) return 0;
  const match = OFFSET_TEXT.exec(text);
  if (match) {
    const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
    if (Number(match[2]) <= 14 && Number(match[3] ?? 0) <= 59) return match[1] === '-' ? -minutes : minutes;
  }
  return MALDIVES_OFFSET_MINUTES;
}

function offsetText(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/** True for a day alone, "Y-m-d": it has no time of day, so the time functions give "" for it. */
export function isLegacyDateOnly(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const match = LEGACY.exec(text.trim());
  return match !== null && match[4] === undefined && fromYmd(text.trim()) !== null;
}

/**
 * Reads "Y-m-d H:i:s" (the seconds may be left out) or "Y-m-d" into the wall clock in Maldives, or null when the text is
 * neither or names a day or time that does not exist ("2026-02-30"). A date and time are taken in `zone` (default Maldives)
 * and moved to Maldives time; a day alone has no time to move, so it stays the same day at 00:00 whatever the zone. Text
 * that is an ISO 8601 moment ("2026-11-22T14:05:00+05:00") is accepted too and read by its own offset.
 */
export function parseLegacy(text: unknown, zone?: LegacyZone): MvtParts | null {
  if (typeof text !== 'string') return null;
  const value = text.trim();
  const match = LEGACY.exec(value);
  if (!match) return parseIso(value);
  if (match[4] === undefined) return fromYmd(value);
  const stamped = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}${offsetText(zoneOffsetMinutes(zone))}`;
  return parseIso(stamped);
}

/** The text as the ISO moment the API takes, "2026-11-22T14:05:00+05:00" (a day alone is 00:00), or null. */
export function legacyToIso(text: unknown, zone?: LegacyZone): string | null {
  const parts = parseLegacy(text, zone);
  return parts ? toIso(parts) : null;
}

/** The Maldives day of the text, "2026-11-22", or "". */
export function legacyYmd(text: unknown, zone?: LegacyZone): string {
  return ymd(parseLegacy(text, zone));
}

/** "Sun 22 Nov", or "". */
export function legacyDay(text: unknown, zone?: LegacyZone): string {
  return formatDay(parseLegacy(text, zone));
}

/** "Sun 22 Nov 2026", or "". */
export function legacyDate(text: unknown, zone?: LegacyZone): string {
  return formatDate(parseLegacy(text, zone));
}

/** "14:05" (24 hours), or "" for a bad text or a day alone. */
export function legacyTime(text: unknown, zone?: LegacyZone): string {
  return isLegacyDateOnly(text) ? '' : formatTime(parseLegacy(text, zone));
}

/** "Sun 22 Nov, 14:05"; a day alone is just "Sun 22 Nov". "" for a bad text. */
export function legacyDayTime(text: unknown, zone?: LegacyZone): string {
  const day = legacyDay(text, zone);
  const time = legacyTime(text, zone);
  return day !== '' && time !== '' ? `${day}, ${time}` : day;
}

/**
 * Writes a moment the way the gateways read it, "Y-m-d H:i:s" in Maldives time: "2026-11-22 14:05:00". Throws a RangeError
 * for something that is not a moment, like the datetime helpers.
 */
export function toLegacyDateTime(input: MvtInput): string {
  const parts = toMvt(input);
  if (!parts) throw new RangeError(`Not a date or time: ${String(input)}`);
  return `${ymd(parts)} ${pad2(parts.hh)}:${pad2(parts.mm)}:${pad2(parts.ss)}`;
}

/** Writes the Maldives day of a moment the way the gateways read it, "Y-m-d". Throws like `toLegacyDateTime`. */
export function toLegacyDate(input: MvtInput): string {
  const parts = toMvt(input);
  if (!parts) throw new RangeError(`Not a date or time: ${String(input)}`);
  return ymd(parts);
}
