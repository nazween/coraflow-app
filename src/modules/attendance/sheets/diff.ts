/**
 * The changes a person makes to a draft sheet, and how they turn into the body of `PATCH /attendance-sheets/{id}`.
 *
 * A change set has the shape of the PATCH body: `{usual?: {...only the keys that changed}, days?: {"YYYY-MM-DD": the whole day}}`.
 * That is what the server takes: `usual` is a patch (a key that is sent replaces the sheet's value), and each day that is sent is the
 * whole day. Days that were not touched are never sent: an untouched day follows the usual times on the server, and `applyChanges`
 * makes the phone's copy follow them the same way (`AttendanceSheetBuilder::defaultDay` and `save`).
 *
 * Everything here is a pure function of a sheet and a change set, so the same code shows a draft before it is saved, rebuilds it
 * from the entries still waiting in the outbox, and works out what to send.
 */
import {
  TIME_KEYS,
  USUAL_TIME_KEYS,
  normaliseOffDays,
  type DayTimes,
  type DayType,
  type Sheet,
  type SheetDay,
  type UsualTimes,
} from '../schemas';

import { autoOtHours, effectiveOtMinutes, formatHoursMinutes, parseHoursMinutes } from './ot';

/** One day as the server takes it (`days["YYYY-MM-DD"]`): the type, the eight times and the typed or worked-out OT hours. */
export interface DayInput extends DayTimes {
  day_type: DayType;
  ot_hours: string | null;
}

/** What changed: the body of the PATCH, and what the outbox keeps. Both parts are optional. */
export interface SheetChanges {
  usual?: Partial<UsualTimes>;
  days?: Record<string, DayInput>;
}

const empty = (value: string | null | undefined): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** The ISO weekday of a "YYYY-MM-DD" date: 1 Monday to 7 Sunday. Calendar arithmetic only, so no time zone matters. */
export function isoWeekday(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

const noTimes = (): DayTimes => ({
  shift1_in: null,
  shift1_out: null,
  break_in: null,
  break_out: null,
  shift2_in: null,
  shift2_out: null,
  ot_start: null,
  ot_end: null,
});

/** The row an untouched day has under the given usual times (`AttendanceSheetBuilder::defaultDay`): OFF on a weekly off day, else work. */
export function defaultDay(usual: UsualTimes, date: string): DayInput {
  const times = noTimes();
  if (usual.weekly_off_days.includes(isoWeekday(date))) return { day_type: 'OFF', ...times, ot_hours: null };
  for (const key of USUAL_TIME_KEYS) times[key] = empty(usual[key]);
  return { day_type: 'work', ...times, ot_hours: null };
}

/**
 * A day as the server stores it after `normalisePosted`: a day that is not work has no times and no overtime, and a work day's
 * overtime is the typed hours or, without them, the two times (zero is none).
 */
export function normaliseInput(input: DayInput): DayInput {
  if (input.day_type !== 'work') return { day_type: input.day_type, ...noTimes(), ot_hours: null };
  const times = noTimes();
  for (const key of TIME_KEYS) times[key] = empty(input[key]);
  const typed = empty(input.ot_hours);
  const minutes = effectiveOtMinutes(typed, times.ot_start, times.ot_end);
  return { day_type: 'work', ...times, ot_hours: minutes ? formatHoursMinutes(minutes) : null };
}

/** Two days are the same when the server would store the same thing for them. */
export function sameDay(a: DayInput, b: DayInput): boolean {
  const left = normaliseInput(a);
  const right = normaliseInput(b);
  if (left.day_type !== right.day_type || empty(left.ot_hours) !== empty(right.ot_hours)) return false;
  return TIME_KEYS.every((key) => left[key] === right[key]);
}

/** A row of a sheet as the input that would store it. */
export function dayInputOf(row: SheetDay): DayInput {
  return { day_type: row.type, ...row.times, ot_hours: row.ot_hours };
}

/** The row for an input: its overtime worked out and `edited` decided against the usual times (a day equal to them is not edited). */
export function rowFor(date: string, input: DayInput, usual: UsualTimes): SheetDay {
  const clean = normaliseInput(input);
  const { day_type, ot_hours, ...times } = clean;
  const auto = autoOtHours(times.ot_start, times.ot_end);
  return {
    date,
    type: day_type,
    times,
    ot_hours,
    ot_typed: ot_hours !== null && ot_hours !== auto,
    edited: !sameDay(clean, defaultDay(usual, date)),
  };
}

/** The usual times with a patch applied: a key in the patch replaces the value, `null` or an empty text clears a time. */
export function mergeUsual(usual: UsualTimes, patch: Partial<UsualTimes> | undefined): UsualTimes {
  if (!patch) return usual;
  const next: UsualTimes = { ...usual };
  for (const key of USUAL_TIME_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = empty(patch[key]);
  }
  if (patch.weekly_off_days !== undefined) next.weekly_off_days = normaliseOffDays(patch.weekly_off_days);
  return next;
}

export function isEmptyChanges(changes: SheetChanges | null | undefined): boolean {
  if (!changes) return true;
  const hasUsual = changes.usual !== undefined && Object.keys(changes.usual).length > 0;
  const hasDays = changes.days !== undefined && Object.keys(changes.days).length > 0;
  return !hasUsual && !hasDays;
}

/** Puts several change sets together, the later one winning where two name the same usual key or the same day. */
export function mergeChanges(...sets: (SheetChanges | null | undefined)[]): SheetChanges {
  let usual: Partial<UsualTimes> | undefined;
  let days: Record<string, DayInput> | undefined;
  for (const set of sets) {
    if (!set) continue;
    if (set.usual && Object.keys(set.usual).length > 0) usual = { ...usual, ...set.usual };
    if (set.days && Object.keys(set.days).length > 0) days = { ...days, ...set.days };
  }
  return { ...(usual ? { usual } : {}), ...(days ? { days } : {}) };
}

/**
 * The sheet as it will be once the server has saved these changes: the usual times replaced, every day that was sent stored as sent,
 * and every other day that was never changed by hand following the new usual times. Two rules are the server's own (`save`):
 * a day that equals the OLD usual pattern counts as untouched and follows the new one, and `edited` is "differs from the new
 * pattern". The sheet's `can`, status and the rest are left as they are.
 */
export function applyChanges(sheet: Sheet, changes: SheetChanges | null | undefined): Sheet {
  if (isEmptyChanges(changes) || !changes) return sheet;
  const oldUsual = sheet.usual;
  const usual = mergeUsual(oldUsual, changes.usual);
  const rows = sheet.rows.map((row): SheetDay => {
    const sent = changes.days?.[row.date];
    const fresh = defaultDay(usual, row.date);
    if (sent) {
      if (sameDay(sent, defaultDay(oldUsual, row.date))) return rowFor(row.date, fresh, usual);
      return rowFor(row.date, sent, usual);
    }
    return row.edited ? row : rowFor(row.date, fresh, usual);
  });
  return { ...sheet, usual, rows };
}

/**
 * The PATCH bodies a change set is sent in, in order: one, or two. In one body the server lets a day that equals the old pattern
 * follow the new usual times (`applyChanges` mirrors that), so a usual change and such a day together would lose what the person
 * typed for the day. When any sent day equals the usual times of `now` (the sheet as the server has it just before this body; only
 * its usual times are read), the usual change goes first, on its own, and every day after it. Without the sheet nothing can be told
 * equal, so the two are always sent apart, which is safe.
 */
export function partsForSave(now: Pick<Sheet, 'usual'> | null, changes: SheetChanges | null | undefined): SheetChanges[] {
  if (isEmptyChanges(changes) || !changes) return [];
  const usual = changes.usual && Object.keys(changes.usual).length > 0 ? changes.usual : undefined;
  const days = changes.days && Object.keys(changes.days).length > 0 ? changes.days : undefined;
  if (!usual || !days) return [changes];
  const apart = now === null || Object.entries(days).some(([date, input]) => sameDay(input, defaultDay(now.usual, date)));
  return apart ? [{ usual }, { days }] : [changes];
}

/** Every key of the usual times whose value differs between two usual blocks, with the value of `after`. */
function usualDifference(before: UsualTimes, after: UsualTimes): Partial<UsualTimes> | undefined {
  const diff: Partial<UsualTimes> = {};
  for (const key of USUAL_TIME_KEYS) {
    if (empty(before[key]) !== empty(after[key])) diff[key] = empty(after[key]);
  }
  const was = normaliseOffDays(before.weekly_off_days).join(',');
  const now = normaliseOffDays(after.weekly_off_days).join(',');
  if (was !== now) diff.weekly_off_days = normaliseOffDays(after.weekly_off_days);
  return Object.keys(diff).length > 0 ? diff : undefined;
}

/**
 * What a person changed between two states of the same sheet: the usual keys that differ, and each day that differs and is, or was,
 * edited by hand. A day that was never edited and still is not edited only moved because the usual times moved, so it is not sent:
 * the server moves it too.
 */
export function diffSheets(before: Sheet, after: Sheet): SheetChanges {
  const usual = usualDifference(before.usual, after.usual);
  const days: Record<string, DayInput> = {};
  const was = new Map(before.rows.map((row) => [row.date, row] as const));
  for (const row of after.rows) {
    const old = was.get(row.date);
    if (!old) continue;
    if (sameDay(dayInputOf(old), dayInputOf(row)) && old.edited === row.edited) continue;
    if (!old.edited && !row.edited) continue;
    days[row.date] = normaliseInput(dayInputOf(row));
  }
  return { ...(usual ? { usual } : {}), ...(Object.keys(days).length > 0 ? { days } : {}) };
}

/**
 * The body of the PATCH: only the usual keys that changed and only the days that changed, each day whole. Null when there is
 * nothing to send. A day's OT hours are the worked-out or typed value the person sees, which the server reads the same way.
 */
export function buildPatchBody(changes: SheetChanges | null | undefined): { usual?: Partial<UsualTimes>; days?: Record<string, DayInput> } | null {
  if (isEmptyChanges(changes) || !changes) return null;
  const body: { usual?: Partial<UsualTimes>; days?: Record<string, DayInput> } = {};
  if (changes.usual && Object.keys(changes.usual).length > 0) body.usual = changes.usual;
  if (changes.days && Object.keys(changes.days).length > 0) body.days = changes.days;
  return body;
}

/** A body read back from an outbox entry (JSON of unknown shape) as a change set; anything else is an empty one. */
export function changesFromBody(body: unknown): SheetChanges {
  if (typeof body !== 'object' || body === null) return {};
  const { usual, days } = body as { usual?: unknown; days?: unknown };
  const out: SheetChanges = {};
  if (typeof usual === 'object' && usual !== null) out.usual = usual as Partial<UsualTimes>;
  if (typeof days === 'object' && days !== null) out.days = days as Record<string, DayInput>;
  return out;
}

/** Hours as "h:mm" for a day input's `ot_hours`, or null: what a person typed, read the way the server reads it. */
export function typedHours(value: string | null | undefined): string | null {
  const minutes = parseHoursMinutes(value);
  return minutes ? formatHoursMinutes(minutes) : null;
}
