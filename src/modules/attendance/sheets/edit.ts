/**
 * What a person can do to one draft sheet, as pure functions from a sheet to a sheet. The screens call one, compare the two sheets
 * with `diffSheets` (diff.ts) and hand the difference to the autosave. They follow the website's page (show.blade.php) step for step:
 * a day that is not work has no times, a day made work with no times gets the usual ones, overtime follows the OT start and end
 * until a person types hours, and the usual times move every day that was never changed by hand.
 */
import { USUAL_TIME_KEYS, type DayType, type Sheet, type TimeKey, type UsualTimes } from '../schemas';

import { applyChanges, dayInputOf, normaliseInput, rowFor, sameDay, type DayInput } from './diff';
import { asHours, autoOtHours } from './ot';

const TIMES: readonly TimeKey[] = ['shift1_in', 'shift1_out', 'break_in', 'break_out', 'shift2_in', 'shift2_out', 'ot_start', 'ot_end'];

/** The row of a date, or undefined when the date is not in the sheet. */
export function dayOf(sheet: Sheet, date: string) {
  return sheet.rows.find((row) => row.date === date);
}

function withInput(sheet: Sheet, date: string, make: (current: DayInput) => DayInput): Sheet {
  let changed = false;
  const rows = sheet.rows.map((row) => {
    if (row.date !== date) return row;
    const input = make(dayInputOf(row));
    const next = rowFor(date, input, sheet.usual);
    if (sameDay(input, dayInputOf(row)) && next.edited === row.edited) return row;
    changed = true;
    return next;
  });
  return changed ? { ...sheet, rows } : sheet;
}

/** Sets the type of a day. A day that is not work loses its times; a day made work with no times at all gets the usual times. */
export function setDayType(sheet: Sheet, date: string, type: DayType): Sheet {
  return withInput(sheet, date, (current) => {
    if (type !== 'work') return normaliseInput({ ...current, day_type: type });
    const noTimes = TIMES.every((key) => current[key] === null || current[key] === '');
    const next: DayInput = { ...current, day_type: 'work' };
    if (noTimes) for (const key of USUAL_TIME_KEYS) next[key] = sheet.usual[key];
    return next;
  });
}

/** Sets one of the eight times of a work day (`null` clears it). The OT hours follow the OT start and end unless they were typed. */
export function setDayTime(sheet: Sheet, date: string, key: TimeKey, value: string | null): Sheet {
  return withInput(sheet, date, (current) => {
    if (current.day_type !== 'work') return current;
    const next: DayInput = { ...current };
    next[key] = value === '' ? null : value;
    const row = dayOf(sheet, date);
    if ((key === 'ot_start' || key === 'ot_end') && row && !row.ot_typed) {
      next.ot_hours = autoOtHours(next.ot_start, next.ot_end) || null;
    }
    return next;
  });
}

/**
 * Sets the overtime hours of a work day from what was typed: "130" is 1:30. An empty text (or zero) hands the hours back to the OT
 * start and end. Text that is not hours is left for the screen to refuse (`isOtHoursValid`); here it changes nothing.
 */
export function setDayOt(sheet: Sheet, date: string, typed: string): Sheet {
  const hours = asHours(typed);
  return withInput(sheet, date, (current) => {
    if (current.day_type !== 'work') return current;
    if (hours === '') return { ...current, ot_hours: autoOtHours(current.ot_start, current.ot_end) || null };
    return { ...current, ot_hours: hours };
  });
}

/** Changes the usual times (a patch). Every day that was never changed by hand follows. */
export function setUsual(sheet: Sheet, patch: Partial<UsualTimes>): Sheet {
  return applyChanges(sheet, { usual: patch });
}

/** Turns one weekday (1 Monday to 7 Sunday) on or off as a weekly day off. */
export function setWeeklyOff(sheet: Sheet, weekday: number, off: boolean): Sheet {
  const days = new Set(sheet.usual.weekly_off_days);
  if (off) days.add(weekday);
  else days.delete(weekday);
  return setUsual(sheet, { weekly_off_days: [...days].sort((a, b) => a - b) });
}

/** Writes the six usual times into every work day, and leaves the overtime of those days alone. */
export function copyUsualToWorkDays(sheet: Sheet): { sheet: Sheet; changed: number } {
  let changed = 0;
  const rows = sheet.rows.map((row) => {
    if (row.type !== 'work') return row;
    const input = dayInputOf(row);
    const next: DayInput = { ...input };
    for (const key of USUAL_TIME_KEYS) next[key] = sheet.usual[key];
    if (sameDay(input, next)) return row;
    changed += 1;
    return rowFor(row.date, next, sheet.usual);
  });
  return changed === 0 ? { sheet, changed } : { sheet: { ...sheet, rows }, changed };
}
