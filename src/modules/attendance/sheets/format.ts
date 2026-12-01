/**
 * Words for the sheet screens: days, times and the status of a sheet. Pure functions, no names or numbers kept.
 */
import { SignatureTooLargeError, legacyDay } from '@/features/opskit';
import { formatDate, formatDateTime, monthName } from '@/lib/format';

import { errorSentence, type ErrorLike, type IconName } from '@/ui';

import { MESSAGE_SIGNATURE_REQUIRED, type Sheet, type SheetDay, type SheetStatus, type SheetSummary } from '../schemas';

import { isoWeekday } from './diff';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "Mon" for ISO weekday 1. */
export const weekdayShort = (weekday: number): string => SHORT_WEEKDAYS[weekday - 1] ?? '';

/** "Mon 23 Nov", or "" for a bad date. */
export function dayTitle(ymd: string): string {
  return legacyDay(ymd);
}

/** "Monday 23 November": what a screen reader says for the day. */
export function spokenDay(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return '';
  return `${WEEKDAYS[isoWeekday(ymd) - 1]} ${Number(match[3])} ${monthName(Number(match[2]))}`;
}

/** The first "in" and the last "out" of a work day, for the compact row: "09:00 – 18:00", "09:00 –", "– 18:00", or "No times". */
export function inOutOf(row: Pick<SheetDay, 'times'>): string {
  const first = row.times.shift1_in ?? row.times.shift2_in;
  const last = row.times.shift2_out ?? row.times.shift1_out;
  if (!first && !last) return 'No times';
  return `${first ?? ''} – ${last ?? ''}`.trim();
}

/** The line under a day's title: the times and the overtime of a work day, a word for any other day. */
export function daySummary(row: SheetDay, typeLabel: string): string {
  if (row.type !== 'work') return typeLabel;
  const parts = [inOutOf(row)];
  if (row.ot_hours) parts.push(`OT ${row.ot_hours}`);
  return parts.join(' · ');
}

export interface StatusLook {
  label: string;
  icon: IconName;
  tone: 'grey' | 'sky' | 'teal' | 'coral';
}

/**
 * The status pill of a sheet: Draft, With HOD, Approved, Returned. A draft with a note from the HOD or HR is "Returned". Always an icon
 * and a word.
 */
export function statusLook(status: SheetStatus, returned: boolean): StatusLook {
  if (status === 'approved') return { label: 'Approved', icon: 'check-circle', tone: 'teal' };
  if (status === 'submitted') return { label: 'With HOD', icon: 'clock', tone: 'sky' };
  if (returned) return { label: 'Returned', icon: 'undo', tone: 'coral' };
  return { label: 'Draft', icon: 'pencil', tone: 'grey' };
}

export function summaryLook(summary: Pick<SheetSummary, 'status' | 'return_note'>): StatusLook {
  return statusLook(summary.status, summary.return_note);
}

export function sheetLook(sheet: Pick<Sheet, 'status' | 'return_note'>): StatusLook {
  return statusLook(sheet.status, sheet.return_note !== null && sheet.return_note !== '');
}

/** "21 Nov – 20 Dec 2026" from the period's own dates when the label is not there. */
export function periodTitle(period: { label: string; start: string; end: string }): string {
  if (period.label) return period.label;
  return `${formatDate(period.start, { year: 'never' })} – ${formatDate(period.end)}`;
}

/** "Submitted 22 Nov 2026, 14:05", or "" without a time. */
export function submittedLine(sheet: Pick<Sheet, 'submitted_at'>): string {
  const when = formatDateTime(sheet.submitted_at);
  return when ? `Submitted ${when}` : '';
}

/** "Signed by Test Hod on 22 Nov 2026" / "Signed on 22 Nov 2026". */
export function signedLine(sheet: Pick<Sheet, 'approver' | 'approved_at'>): string {
  const when = formatDate(sheet.approved_at);
  const by = sheet.approver?.name ? ` by ${sheet.approver.name}` : '';
  return `Signed${by}${when ? ` on ${when}` : ''}`;
}

/**
 * The sentence for a drawing the pad could not turn into a picture (`toDataUrl()` rejected): the kit's own words for a signature
 * that is too detailed to send, since they say what to do about it, and for anything else the sentence every failure gets, never
 * a technical message.
 */
export function signatureFailureSentence(error: unknown): string {
  if (error instanceof SignatureTooLargeError) return error.message;
  return errorSentence(error as ErrorLike) || MESSAGE_SIGNATURE_REQUIRED;
}

/** Whether the sheet belongs to the person looking at it: the same person in `users.id`, or in the staff ID when the id is missing. */
export function isOwnSheet(sheet: Pick<Sheet, 'owner'>, viewer: { id: number; staff_id: string } | null | undefined): boolean {
  const owner = sheet.owner;
  if (!owner || !viewer) return false;
  if (owner.id !== null) return owner.id === viewer.id;
  const staffId = owner.staff_id.toLowerCase();
  return staffId !== '' && staffId === viewer.staff_id.toLowerCase();
}

/** What the "Went straight to HR" banner says under its title: to the HOD whose sheet it is, and to anybody else looking at it. */
export const WENT_STRAIGHT_TO_HR_OWN = 'Your own sheet is signed by you, so it did not wait for an HOD.';
export const WENT_STRAIGHT_TO_HR_OTHER = "An HOD's own sheet is signed by the same person, so it did not wait for another HOD.";

/** The HOD's own sheet goes straight to HR: it is approved at submit, and the same person is its owner and its approver. */
export function wentStraightToHr(sheet: Pick<Sheet, 'status' | 'owner' | 'approver'>): boolean {
  if (sheet.status !== 'approved' || !sheet.owner || !sheet.approver) return false;
  const owner = sheet.owner.staff_id.toLowerCase();
  return owner !== '' && owner === sheet.approver.staff_id.toLowerCase();
}

/** "1 night"-style counts: "28 days". */
export function dayCount(period: { start: string; end: string }): number {
  const parse = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const days = Math.round((parse(period.end) - parse(period.start)) / 86_400_000) + 1;
  return Number.isFinite(days) && days > 0 ? days : 0;
}
