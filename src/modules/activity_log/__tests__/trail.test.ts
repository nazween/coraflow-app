import type { TrailEntry } from '../schemas';
import { TRAIL_TYPES, isSubjectId, isTrailType, orderTrail, trailSubject, trailTypeLabel } from '../trail';

const entry = (at: string | null, text: string): TrailEntry => ({ at, at_label: at ?? '', text });

describe('the subjects', () => {
  it('knows trip, event and attendance_sheet, and nothing else', () => {
    expect([...TRAIL_TYPES]).toEqual(['trip', 'event', 'attendance_sheet']);
    for (const type of TRAIL_TYPES) expect(isTrailType(type)).toBe(true);
    for (const other of ['Trip', 'sheet', 'attendance-sheet', 'task', '', undefined, 7]) expect(isTrailType(other)).toBe(false);
  });

  it('accepts a plain number as the id and refuses the rest, as the server does', () => {
    for (const ok of ['1', '12', '999999999999999999']) expect(isSubjectId(ok)).toBe(true);
    for (const bad of ['0', '012', '-1', '1.5', 'abc', '', '1 ', '1000000000000000000', undefined]) expect(isSubjectId(bad)).toBe(false);
  });

  it('gives a subject only when both parts are right', () => {
    expect(trailSubject('trip', '5')).toEqual({ type: 'trip', id: '5' });
    expect(trailSubject('task', '5')).toBeNull();
    expect(trailSubject('trip', 'x')).toBeNull();
    expect(trailSubject(undefined, undefined)).toBeNull();
  });

  it('has words for each type', () => {
    expect(TRAIL_TYPES.map(trailTypeLabel)).toEqual(['Trip', 'Event', 'Attendance sheet']);
  });
});

describe('orderTrail', () => {
  it('puts the newest moment first, whatever order the server used', () => {
    const list = [entry('2026-11-10T10:01:00+05:00', 'oldest'), entry('2026-11-10T10:03:00+05:00', 'newest'), entry('2026-11-10T10:02:00+05:00', 'middle')];
    expect(orderTrail(list).map((e) => e.text)).toEqual(['newest', 'middle', 'oldest']);
  });

  it('compares moments, not text: another offset is the same instant', () => {
    const list = [entry('2026-11-10T10:00:00+05:00', 'five hours ahead, so earlier'), entry('2026-11-10T06:00:00+00:00', 'later in real time')];
    // 10:00 at +05:00 is 05:00 UTC; 06:00 UTC is an hour later.
    expect(orderTrail(list).map((e) => e.text)).toEqual(['later in real time', 'five hours ahead, so earlier']);
  });

  it('keeps the server order for equal moments', () => {
    const same = '2026-11-10T10:00:00+05:00';
    expect(orderTrail([entry(same, 'a'), entry(same, 'b'), entry(same, 'c')]).map((e) => e.text)).toEqual(['a', 'b', 'c']);
  });

  it('leaves an entry without a usable at in its own place and sorts the dated ones around it', () => {
    const list = [
      entry('2026-11-10T10:01:00+05:00', 'old'),
      entry(null, 'undated'),
      entry('2026-11-10T10:09:00+05:00', 'new'),
      entry('garbage', 'unreadable'),
      entry('2026-11-10T10:05:00+05:00', 'mid'),
    ];
    expect(orderTrail(list).map((e) => e.text)).toEqual(['new', 'undated', 'mid', 'unreadable', 'old']);
  });

  it('returns the list as it came when nothing is dated', () => {
    const list = [entry(null, 'a'), entry(null, 'b')];
    expect(orderTrail(list)).toEqual(list);
  });

  it('does not change the list it was given', () => {
    const list = [entry('2026-11-10T10:01:00+05:00', 'old'), entry('2026-11-10T10:02:00+05:00', 'new')];
    const copy = [...list];
    orderTrail(list);
    expect(list).toEqual(copy);
  });

  it('handles an empty trail', () => {
    expect(orderTrail([])).toEqual([]);
  });
});
