/**
 * Dates and sentences of the exit pass screens. Dates come from the API as "YYYY-MM-DD" and are shown in Maldives time through
 * the datetime kit, never through the phone's own zone.
 */
import { MONTHS_SHORT, WEEKDAYS_LONG, durationLabel, formatRange, nowMvt, toMvt, weekdayOf } from '@/features/datetime';
import type { OutBackTime } from '@/features/workflow';

import type { ExitPass, OnBehalfResult, OnBehalfSkip, PassFields } from './types';

/** "Sun 22 Nov to Tue 24 Nov" (the year is added when the two days are in different years). Falls back to the raw text. */
export function rangeText(pass: Pick<PassFields, 'departure_date' | 'return_date'>): string {
  const text = formatRange(pass.departure_date, pass.return_date);
  return text !== '' ? text : [pass.departure_date, pass.return_date].filter((part) => part !== '').join(' to ');
}

/** "3 days" or "1 day": both ends count, as a person says it. */
export function daysText(pass: Pick<PassFields, 'departure_date' | 'return_date'>): string {
  return durationLabel(pass.departure_date, pass.return_date);
}

/**
 * One end of the Out and Back card. A pass has days, not times, so the big numerals are the day and month ("24 Nov") and the line
 * under them is the weekday ("Tuesday", with the year when it is not this year).
 */
export function outBackSide(ymd: string): OutBackTime {
  const parts = toMvt(ymd);
  if (!parts) return { time: ymd || 'Not set', date: '' };
  const weekday = WEEKDAYS_LONG[weekdayOf(parts)];
  const year = parts.y === nowMvt().y ? '' : ` ${parts.y}`;
  return { time: `${parts.d} ${MONTHS_SHORT[parts.m - 1]}`, date: `${weekday}${year}` };
}

/** What the Out and Back card needs for a pass. */
export function outBack(pass: Pick<ExitPass, 'departure_date' | 'return_date'>) {
  return { out: outBackSide(pass.departure_date), back: outBackSide(pass.return_date), duration: daysText(pass) || 'Same day' };
}

/** The words for why a person was left out of an on-behalf request. */
export const SKIP_REASONS: Record<string, string> = {
  open_pass_exists: 'already has a pass waiting',
  not_allowed: "isn't someone you can ask for",
  duplicate: 'was chosen twice',
  failed: "couldn't be saved",
};

export function skipReason(reason: string): string {
  return SKIP_REASONS[reason] ?? 'was left out';
}

/**
 * The line of the result sheet: "2 passes created. 1 skipped: already has a pass waiting." When the people left out have more than
 * one reason the line only counts them and the sheet lists each one.
 */
export function resultSentence(result: Pick<OnBehalfResult, 'created' | 'skipped'>): string {
  const made = result.created.length;
  const first = made === 0 ? 'No passes were created.' : `${made} ${made === 1 ? 'pass' : 'passes'} created.`;
  const left = result.skipped.length;
  if (left === 0) return first;
  const reasons = [...new Set(result.skipped.map((skip) => skip.reason))];
  const why = reasons.length === 1 ? `: ${skipReason(reasons[0])}` : '';
  return `${first} ${left} skipped${why}.`;
}

/** A person left out, as "Name, reason". `names` maps staff IDs to the names the person chose. */
export function skippedLine(skip: OnBehalfSkip, names: ReadonlyMap<string, string>): string {
  const name = names.get(skip.staff_id.toLowerCase()) ?? skip.staff_id;
  return `${name} ${skipReason(skip.reason)}`;
}

/** The accessibility label of a row of a list. */
export function passSummary(pass: ExitPass, status: string, showPerson: boolean): string {
  const who = showPerson ? `${pass.person.name}, ` : '';
  return `${who}${pass.destination}, ${rangeText(pass)}, ${status}`;
}
