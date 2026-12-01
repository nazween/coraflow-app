/**
 * The dates of CoraAudit (task C-APP-AUD-01; every audit screen reads dates through this file).
 *
 * The audit gateway passes the website's answers through unchanged, so a moment is the website's wall-clock text
 * "Y-m-d H:i:s" (for example "2026-11-22 14:05:00") and a day is "Y-m-d". Neither carries an offset. The answer's
 * `meta.tz` names the zone the server wrote them in (today always "Indian/Maldives", a fixed UTC+05:00) and
 * `meta.datetime_format` says how. This file reads a text with that zone, through the legacy date helpers of the
 * operations kit, and writes it in Maldives time whatever zone the phone is set to. Pass `meta.tz` as `zone`; left out,
 * the zone is Maldives.
 *
 * Every reader answers null and every formatter "" for a text it cannot read, so a screen shows `label || '–'` and never
 * "Invalid Date".
 */
import type { MvtInput, MvtParts } from '@/features/datetime';
import {
  isLegacyDateOnly,
  legacyDate,
  legacyDay,
  legacyDayTime,
  legacyTime,
  legacyToIso,
  legacyYmd,
  parseLegacy,
  toLegacyDate,
  toLegacyDateTime,
  type LegacyZone,
} from '@/features/opskit';

export type { LegacyZone, MvtParts };

/** The format the gateway says it uses in `meta.datetime_format`. */
export const AUDIT_DATETIME_FORMAT = 'Y-m-d H:i:s';

/** The zone of the answers when `meta.tz` is missing. */
export const AUDIT_DEFAULT_ZONE = 'Indian/Maldives';

/** The zone an answer's `meta` names, or undefined (which every function here reads as Maldives time). */
export function zoneOf(meta: { tz?: unknown } | null | undefined): LegacyZone {
  const tz = meta?.tz;
  return typeof tz === 'string' && tz.trim() !== '' ? tz : undefined;
}

/** The wall clock in Maldives time of a gateway text, or null. A day alone is that day at 00:00. */
export function parseAuditDate(text: unknown, zone?: LegacyZone): MvtParts | null {
  return parseLegacy(text, zone);
}

/** The text as an ISO 8601 moment with the Maldives offset ("2026-11-22T14:05:00+05:00"), or null. */
export function auditIso(text: unknown, zone?: LegacyZone): string | null {
  return legacyToIso(text, zone);
}

/** The text as epoch milliseconds, or null. For comparing with the clock ("is it late?"). */
export function auditInstant(text: unknown, zone?: LegacyZone): number | null {
  const iso = legacyToIso(text, zone);
  if (iso === null) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** "Sun 22 Nov, 14:05" in Maldives time; a day alone is just "Sun 22 Nov". "" when unreadable. */
export function auditDateTime(text: unknown, zone?: LegacyZone): string {
  return legacyDayTime(text, zone);
}

/** "Sun 22 Nov" in Maldives time, or "". */
export function auditDay(text: unknown, zone?: LegacyZone): string {
  return legacyDay(text, zone);
}

/** "Sun 22 Nov 2026" in Maldives time, or "". */
export function auditDate(text: unknown, zone?: LegacyZone): string {
  return legacyDate(text, zone);
}

/** "14:05" in Maldives time, or "" (also "" for a day alone, which has no time). */
export function auditTime(text: unknown, zone?: LegacyZone): string {
  return legacyTime(text, zone);
}

/** The Maldives day, "2026-11-22", or "". */
export function auditYmd(text: unknown, zone?: LegacyZone): string {
  return legacyYmd(text, zone);
}

/**
 * True when the moment is before `now` (default: the clock). A day alone counts as over once its day is over: "due Sun 22
 * Nov" is late from Monday 00:00, not from Sunday 00:00. False for a text that cannot be read.
 */
export function isAuditPast(text: unknown, zone?: LegacyZone, now: number = Date.now()): boolean {
  const start = auditInstant(text, zone);
  if (start === null) return false;
  return isLegacyDateOnly(text) ? start + 86_400_000 <= now : start < now;
}

/** "1 h 05 min", "42 min", "30 s"; "" for nothing readable. For `duration_seconds`. */
export function auditDuration(seconds: unknown): string {
  const total = typeof seconds === 'string' ? (seconds.trim() === '' ? NaN : Number(seconds)) : seconds;
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) return '';
  const whole = Math.round(total);
  if (whole < 60) return `${whole} s`;
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} h ${rest < 10 ? `0${rest}` : rest} min`;
}

/** A moment written the way the gateway reads it, "2026-11-22 14:05:00", in Maldives time. */
export function toAuditDateTime(input: MvtInput): string {
  return toLegacyDateTime(input);
}

/** A day written the way the gateway reads it, "2026-11-22", in Maldives time. */
export function toAuditDate(input: MvtInput): string {
  return toLegacyDate(input);
}
