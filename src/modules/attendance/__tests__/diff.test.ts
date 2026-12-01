/**
 * The diff that builds the PATCH body, and the rules the phone's copy of a sheet follows so that it agrees with the server
 * (AttendanceSheetBuilder::save, defaultDay): untouched days follow the usual times, a day equal to the old pattern counts as untouched,
 * and `edited` means "differs from the new pattern".
 */
import { parseSheet, type Sheet } from '../schemas';
import {
  applyChanges,
  buildPatchBody,
  changesFromBody,
  defaultDay,
  diffSheets,
  isEmptyChanges,
  isoWeekday,
  mergeChanges,
  normaliseInput,
  partsForSave,
  sameDay,
  type DayInput,
} from '../sheets/diff';
import { copyUsualToWorkDays, setDayOt, setDayTime, setDayType, setUsual, setWeeklyOff } from '../sheets/edit';
import { rawRow, rawSheet } from '../sheets/testing/portal';

const sheet = (overrides: Record<string, unknown> = {}): Sheet => parseSheet(rawSheet(overrides)) as Sheet;
const row = (s: Sheet, date: string) => s.rows.find((candidate) => candidate.date === date)!;

// 2026-11-21 is a Saturday. Fridays of the period: 11-27, 12-04, 12-11, 12-18.
const SAT = '2026-11-21';
const SUN = '2026-11-22';
const FRI = '2026-11-27';

describe('the usual pattern', () => {
  it('knows the ISO weekday of a date', () => {
    expect(isoWeekday(SAT)).toBe(6);
    expect(isoWeekday(SUN)).toBe(7);
    expect(isoWeekday('2026-11-23')).toBe(1);
    expect(isoWeekday(FRI)).toBe(5);
  });

  it('gives OFF on a weekly off day and work with the usual times on any other', () => {
    const s = sheet();
    expect(defaultDay(s.usual, FRI)).toMatchObject({ day_type: 'OFF', shift1_in: null, shift1_out: null, ot_hours: null });
    expect(defaultDay(s.usual, SAT)).toMatchObject({ day_type: 'work', shift1_in: '09:00', shift1_out: '18:00', break_in: null, ot_start: null });
  });
});

describe('what the server stores for a day', () => {
  const work: DayInput = { day_type: 'work', shift1_in: '08:00', shift1_out: '17:00', break_in: null, break_out: null, shift2_in: null, shift2_out: null, ot_start: '18:00', ot_end: '20:00', ot_hours: null };

  it('works the overtime out of the OT start and end when none was typed', () => {
    expect(normaliseInput(work).ot_hours).toBe('2:00');
  });

  it('lets typed hours win, and drops zero', () => {
    expect(normaliseInput({ ...work, ot_hours: '1:15' }).ot_hours).toBe('1:15');
    expect(normaliseInput({ ...work, ot_hours: '0:00' }).ot_hours).toBeNull();
  });

  it('drops every time and the overtime of a day that is not work', () => {
    expect(normaliseInput({ ...work, day_type: 'AL' })).toMatchObject({ day_type: 'AL', shift1_in: null, ot_start: null, ot_hours: null });
  });

  it('calls two days the same when the server would store the same thing', () => {
    expect(sameDay(work, { ...work, ot_hours: '2:00' })).toBe(true);
    expect(sameDay(work, { ...work, ot_hours: '3:00' })).toBe(false);
    expect(sameDay({ ...work, day_type: 'AL' }, { ...work, day_type: 'AL', shift1_in: '10:00' })).toBe(true);
  });
});

describe('applyChanges: the sheet as it will be once the server has saved the changes', () => {
  it('changes nothing for an empty change set', () => {
    const s = sheet();
    expect(applyChanges(s, {})).toBe(s);
    expect(applyChanges(s, null)).toBe(s);
  });

  it('stores a day as sent and marks it edited', () => {
    const s = applyChanges(sheet(), { days: { [SAT]: { ...defaultDay(sheet().usual, SAT), shift1_in: '08:00' } } });
    expect(row(s, SAT)).toMatchObject({ type: 'work', times: expect.objectContaining({ shift1_in: '08:00', shift1_out: '18:00' }), edited: true });
    expect(row(s, SUN).edited).toBe(false);
  });

  it('works the overtime out for the day it stores', () => {
    const s = applyChanges(sheet(), { days: { [SAT]: { ...defaultDay(sheet().usual, SAT), ot_start: '22:00', ot_end: '02:00' } } });
    expect(row(s, SAT)).toMatchObject({ ot_hours: '4:00', ot_typed: false });
    const typed = applyChanges(sheet(), { days: { [SAT]: { ...defaultDay(sheet().usual, SAT), ot_start: '22:00', ot_end: '02:00', ot_hours: '1:30' } } });
    expect(row(typed, SAT)).toMatchObject({ ot_hours: '1:30', ot_typed: true });
  });

  it('moves every day that was never changed by hand when the usual times change, and leaves an edited day alone', () => {
    const base = sheet({ rows: [rawRow(SAT, { edited: true, times: { ...rawRow(SAT).times, shift1_in: '07:00' } }), rawRow(SUN), rawRow(FRI)] });
    const s = applyChanges(base, { usual: { shift1_in: '08:30' } });
    expect(s.usual.shift1_in).toBe('08:30');
    expect(row(s, SUN).times.shift1_in).toBe('08:30');
    expect(row(s, SAT).times.shift1_in).toBe('07:00');
    expect(row(s, SAT).edited).toBe(true);
    expect(row(s, FRI).type).toBe('OFF');
  });

  it('turns a day into OFF when its weekday becomes a weekly off day', () => {
    const s = applyChanges(sheet(), { usual: { weekly_off_days: [5, 6] } });
    expect(row(s, SAT)).toMatchObject({ type: 'OFF', edited: false });
    expect(row(s, SUN).type).toBe('work');
  });

  it('treats a day equal to the OLD pattern as untouched, so it follows the new one (the server\'s own rule)', () => {
    const s = applyChanges(sheet(), { usual: { shift1_in: '08:30' }, days: { [SAT]: defaultDay(sheet().usual, SAT) } });
    expect(row(s, SAT)).toMatchObject({ edited: false });
    expect(row(s, SAT).times.shift1_in).toBe('08:30');
  });

  it('marks a day edited only when it differs from the NEW pattern', () => {
    const matchesNew = { ...defaultDay(sheet().usual, SAT), shift1_in: '08:30' };
    const s = applyChanges(sheet(), { usual: { shift1_in: '08:30' }, days: { [SAT]: matchesNew } });
    expect(row(s, SAT).edited).toBe(false);
  });
});

describe('diffSheets: what a person changed', () => {
  it('is nothing when nothing changed', () => {
    const s = sheet();
    expect(isEmptyChanges(diffSheets(s, s))).toBe(true);
  });

  it('sends the one day that changed, whole, and nothing else', () => {
    const before = sheet();
    const after = setDayTime(before, SAT, 'shift1_in', '08:00');
    const changes = diffSheets(before, after);
    expect(Object.keys(changes.days ?? {})).toEqual([SAT]);
    expect(changes.usual).toBeUndefined();
    expect(changes.days?.[SAT]).toEqual({
      day_type: 'work',
      shift1_in: '08:00',
      shift1_out: '18:00',
      break_in: null,
      break_out: null,
      shift2_in: null,
      shift2_out: null,
      ot_start: null,
      ot_end: null,
      ot_hours: null,
    });
  });

  it('sends only the usual keys that changed, and not the days that merely follow them', () => {
    const before = sheet();
    const after = setUsual(before, { shift1_in: '08:30' });
    expect(row(after, SAT).times.shift1_in).toBe('08:30'); // the phone shows them following
    const changes = diffSheets(before, after);
    expect(changes).toEqual({ usual: { shift1_in: '08:30' } });
  });

  it('sends the weekly off days as a whole list when they change', () => {
    const changes = diffSheets(sheet(), setWeeklyOff(sheet(), 6, true));
    expect(changes).toEqual({ usual: { weekly_off_days: [5, 6] } });
  });

  it('sends a day that was edited and is put back to the usual pattern, so the server forgets the edit', () => {
    const edited = setDayTime(sheet(), SAT, 'shift1_in', '08:00');
    const reverted = setDayTime(edited, SAT, 'shift1_in', '09:00');
    expect(row(reverted, SAT).edited).toBe(false);
    // Against the saved sheet (where the day is edited), the put-back day is a change.
    const saved = applyChanges(sheet(), diffSheets(sheet(), edited));
    expect(row(saved, SAT).edited).toBe(true);
    expect(diffSheets(saved, reverted).days?.[SAT]).toMatchObject({ day_type: 'work', shift1_in: '09:00' });
  });

  it('carries the worked-out overtime in the day it sends', () => {
    const after = setDayTime(setDayTime(sheet(), SAT, 'ot_start', '18:00'), SAT, 'ot_end', '20:30');
    expect(diffSheets(sheet(), after).days?.[SAT]).toMatchObject({ ot_start: '18:00', ot_end: '20:30', ot_hours: '2:30' });
  });
});

describe('putting change sets together', () => {
  const day = (type: string): DayInput => ({ ...defaultDay(sheet().usual, SAT), day_type: type });

  it('lets the later change win for the same usual key or the same day, and keeps the rest', () => {
    const merged = mergeChanges(
      { usual: { shift1_in: '08:00', shift1_out: '17:00' }, days: { [SAT]: day('AL'), [SUN]: day('SL') } },
      { usual: { shift1_in: '08:30' }, days: { [SAT]: day('PH') } },
      null,
    );
    expect(merged.usual).toEqual({ shift1_in: '08:30', shift1_out: '17:00' });
    expect(merged.days?.[SAT].day_type).toBe('PH');
    expect(merged.days?.[SUN].day_type).toBe('SL');
  });

  it('builds the PATCH body: only what changed, and null when there is nothing', () => {
    expect(buildPatchBody({})).toBeNull();
    expect(buildPatchBody({ usual: {}, days: {} })).toBeNull();
    expect(buildPatchBody({ usual: { shift1_in: '08:00' } })).toEqual({ usual: { shift1_in: '08:00' } });
    expect(buildPatchBody({ days: { [SAT]: day('AL') } })).toEqual({ days: { [SAT]: day('AL') } });
  });

  it('reads a body back from an outbox entry', () => {
    expect(changesFromBody({ usual: { shift1_in: '08:00' }, days: { [SAT]: day('AL') }, junk: 1 })).toEqual({ usual: { shift1_in: '08:00' }, days: { [SAT]: day('AL') } });
    expect(changesFromBody(null)).toEqual({});
    expect(changesFromBody('text')).toEqual({});
  });
});

describe('partsForSave: the PATCH bodies a change set is sent in, in order', () => {
  const day = (type: string): DayInput => ({ ...defaultDay(sheet().usual, SAT), day_type: type });
  const moved = { usual: { shift1_in: '08:30' } };

  it('is one body, the change set itself, when no sent day equals the usual times the sheet has now', () => {
    const base = sheet();
    expect(partsForSave(base, moved)).toEqual([moved]);
    expect(partsForSave(base, { days: { [SAT]: day('AL') } })).toEqual([{ days: { [SAT]: day('AL') } }]);
    const own = { ...defaultDay(base.usual, SAT), shift1_in: '07:00' };
    expect(partsForSave(base, { ...moved, days: { [SAT]: own } })).toEqual([{ ...moved, days: { [SAT]: own } }]);
    expect(partsForSave(base, {})).toEqual([]);
    expect(partsForSave(base, null)).toEqual([]);
    expect(partsForSave(base, { usual: {}, days: {} })).toEqual([]);
  });

  it('is the usual change first, on its own, and the days after it, when a sent day equals those usual times', () => {
    const base = sheet();
    const back = defaultDay(base.usual, SAT);
    expect(partsForSave(base, { ...moved, days: { [SAT]: back, [SUN]: day('AL') } })).toEqual([moved, { days: { [SAT]: back, [SUN]: day('AL') } }]);
    // So that Saturday stays a working day with those times even though its weekday becomes a weekly off day.
    expect(partsForSave(base, { usual: { weekly_off_days: [5, 6] }, days: { [SAT]: back } })).toEqual([{ usual: { weekly_off_days: [5, 6] } }, { days: { [SAT]: back } }]);
  });

  it('judges against the sheet it is given: a day that equals only an earlier pattern stays in the one body', () => {
    const now = applyChanges(sheet(), moved);
    expect(partsForSave(now, { usual: { break_in: '12:00' }, days: { [SAT]: defaultDay(sheet().usual, SAT) } })).toHaveLength(1);
  });

  it('sends the two apart when the sheet is not known, since nothing can be told equal', () => {
    expect(partsForSave(null, { ...moved, days: { [SAT]: day('AL') } })).toEqual([moved, { days: { [SAT]: day('AL') } }]);
  });

  it('laid over the sheet in its parts, shows every day as it was typed; in one body, the server would let the day follow', () => {
    const base = sheet();
    const changes = { ...moved, days: { [SAT]: defaultDay(base.usual, SAT) } };
    // One PATCH: the server's own rule (a day equal to the old pattern is untouched) lets Saturday follow to 08:30.
    expect(row(applyChanges(base, changes), SAT)).toMatchObject({ times: expect.objectContaining({ shift1_in: '08:30' }), edited: false });
    // Two PATCHes, usual first: Saturday keeps 09:00, marked edited, while Sunday follows.
    const shown = partsForSave(base, changes).reduce((s, part) => applyChanges(s, part), base);
    expect(row(shown, SAT)).toMatchObject({ times: expect.objectContaining({ shift1_in: '09:00' }), edited: true });
    expect(row(shown, SUN)).toMatchObject({ times: expect.objectContaining({ shift1_in: '08:30' }), edited: false });
    expect(shown.usual.shift1_in).toBe('08:30');
  });
});

describe('the edits of the screens (the website page, step for step)', () => {
  it('a day that is not work loses its times; made work again with no times it gets the usual ones', () => {
    const off = setDayType(sheet(), SAT, 'AL');
    expect(row(off, SAT)).toMatchObject({ type: 'AL', edited: true });
    expect(row(off, SAT).times.shift1_in).toBeNull();
    const back = setDayType(off, SAT, 'work');
    expect(row(back, SAT)).toMatchObject({ type: 'work', edited: false });
    expect(row(back, SAT).times).toMatchObject({ shift1_in: '09:00', shift1_out: '18:00' });
  });

  it('a work day made OFF and a weekly off day made work both count as edited', () => {
    expect(row(setDayType(sheet(), SAT, 'OFF'), SAT).edited).toBe(true);
    const friday = setDayType(sheet(), FRI, 'work');
    expect(row(friday, FRI)).toMatchObject({ type: 'work', edited: true });
    expect(row(friday, FRI).times.shift1_in).toBe('09:00');
  });

  it('times can only be set on a work day', () => {
    const s = sheet();
    expect(setDayTime(s, FRI, 'shift1_in', '08:00')).toBe(s);
  });

  it('overtime follows the OT start and end until hours are typed, and typed hours stay', () => {
    let s = setDayTime(sheet(), SAT, 'ot_start', '18:00');
    expect(row(s, SAT).ot_hours).toBeNull();
    s = setDayTime(s, SAT, 'ot_end', '19:15');
    expect(row(s, SAT)).toMatchObject({ ot_hours: '1:15', ot_typed: false });
    s = setDayOt(s, SAT, '230');
    expect(row(s, SAT)).toMatchObject({ ot_hours: '2:30', ot_typed: true });
    s = setDayTime(s, SAT, 'ot_end', '21:00');
    expect(row(s, SAT).ot_hours).toBe('2:30');
    s = setDayOt(s, SAT, '');
    expect(row(s, SAT)).toMatchObject({ ot_hours: '3:00', ot_typed: false });
  });

  it('copies the usual times into every work day and leaves the overtime and the other days alone', () => {
    let s = setDayTime(sheet(), SAT, 'shift1_in', '08:00');
    s = setDayTime(s, SAT, 'ot_start', '18:00');
    s = setDayTime(s, SAT, 'ot_end', '19:00');
    s = setDayType(s, SUN, 'AL');
    const { sheet: copied, changed } = copyUsualToWorkDays(s);
    expect(changed).toBe(1);
    expect(row(copied, SAT).times).toMatchObject({ shift1_in: '09:00', shift1_out: '18:00', ot_start: '18:00', ot_end: '19:00' });
    expect(row(copied, SAT).ot_hours).toBe('1:00');
    expect(row(copied, SUN).type).toBe('AL');
    expect(copyUsualToWorkDays(copied)).toEqual({ sheet: copied, changed: 0 });
  });
});
