import { MAX_RANGE_DAYS, activitiesOn, coversDay, dayCount, firstDayOf, firstOfMonth, gridRange, inGrid, lastDayOf, marksFor, monthOf, sortForDay } from '../month';
import { allDay, timed } from '../testing/fixtures';

describe('the range a month grid asks the server for', () => {
  it('is the 42 days of the grid, Monday first, so the dots of the neighbouring days are right too', () => {
    // 1 November 2026 is a Sunday: the grid starts on Monday 26 October and ends on Sunday 6 December.
    expect(gridRange('2026-11-01')).toEqual({ from: '2026-10-26', to: '2026-12-06' });
    // A month that starts on a Monday has no days before it.
    expect(gridRange('2026-06-15')).toEqual({ from: '2026-06-01', to: '2026-07-12' });
    expect(gridRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-03-14' });
  });

  it('never asks for more than the 62 days the server answers', () => {
    for (let month = 1; month <= 12; month += 1) {
      const range = gridRange(`2026-${String(month).padStart(2, '0')}-01`);
      expect(range).not.toBeNull();
      const days = (Date.parse(`${range!.to}T00:00:00Z`) - Date.parse(`${range!.from}T00:00:00Z`)) / 86_400_000;
      expect(days).toBe(41);
      expect(days).toBeLessThanOrEqual(MAX_RANGE_DAYS);
    }
  });

  it('is null for text that is not a month', () => {
    expect(gridRange('nonsense')).toBeNull();
    expect(gridRange('2026-13-01')).toBeNull();
    expect(firstOfMonth('2026-11-17')).toBe('2026-11-01');
    expect(firstOfMonth('2026-11')).toBe('2026-11-01');
    expect(monthOf('2026-11-17')).toBe('2026-11');
    expect(monthOf('2026-11-30T23:30:00+05:00')).toBe('2026-11');
  });

  it('says whether a day is one the grid shows', () => {
    expect(inGrid('2026-11-01', '2026-10-26')).toBe(true);
    expect(inGrid('2026-11-01', '2026-12-06')).toBe(true);
    expect(inGrid('2026-11-01', '2026-12-07')).toBe(false);
    expect(inGrid('2026-11-01', '2026-10-25')).toBe(false);
  });
});

describe('the days an activity covers', () => {
  it('is its own day for a timed activity, with or without an end', () => {
    const a = timed(1, '2026-11-12', '09:00', '11:00');
    expect([firstDayOf(a), lastDayOf(a)]).toEqual(['2026-11-12', '2026-11-12']);
    const open = timed(2, '2026-11-12', '09:00', null);
    expect(lastDayOf(open)).toBe('2026-11-12');
    expect(dayCount(open)).toBe(1);
  });

  it('runs from the first day to the date of end_at for an all-day activity', () => {
    const a = allDay(1, '2026-11-12', '2026-11-14');
    expect([firstDayOf(a), lastDayOf(a)]).toEqual(['2026-11-12', '2026-11-14']);
    expect(dayCount(a)).toBe(3);
    expect(coversDay(a, '2026-11-13')).toBe(true);
    expect(coversDay(a, '2026-11-15')).toBe(false);
    expect(coversDay(a, '2026-11-11')).toBe(false);
  });

  it('covers a later day for a timed activity that ends after midnight, but an end at midnight belongs to the day before', () => {
    const overnight = { ...timed(1, '2026-11-12', '22:00', null), end_at: '2026-11-13T02:00:00+05:00' };
    expect(lastDayOf(overnight)).toBe('2026-11-13');
    const untilMidnight = { ...timed(2, '2026-11-12', '20:00', null), end_at: '2026-11-13T00:00:00+05:00' };
    expect(lastDayOf(untilMidnight)).toBe('2026-11-12');
  });

  it('uses the Maldives day, not the day in another offset', () => {
    // 19:30 UTC on the 12th is 00:30 on the 13th in Maldives.
    const a = { ...timed(1, '2026-11-12'), start_at: '2026-11-12T19:30:00Z', end_at: null };
    expect(firstDayOf(a)).toBe('2026-11-13');
  });

  it('ignores an end that is before the start', () => {
    const odd = { ...timed(1, '2026-11-12', '09:00', null), end_at: '2026-11-10T10:00:00+05:00' };
    expect(lastDayOf(odd)).toBe('2026-11-12');
  });
});

describe('the dots', () => {
  const range = gridRange('2026-11-01')!;

  it('counts the activities of each day', () => {
    const marks = marksFor(
      [timed(1, '2026-11-10'), timed(2, '2026-11-10', '14:00', '15:00'), timed(3, '2026-11-11'), timed(4, '2026-11-10', '18:00', null)],
      range,
    );
    expect(marks['2026-11-10']).toEqual({ count: 3 });
    expect(marks['2026-11-11']).toEqual({ count: 1 });
    expect(marks['2026-11-12']).toBeUndefined();
  });

  it('marks every day a multi-day activity covers', () => {
    const marks = marksFor([allDay(1, '2026-11-12', '2026-11-14'), timed(2, '2026-11-13')], range);
    expect(Object.keys(marks).sort()).toEqual(['2026-11-12', '2026-11-13', '2026-11-14']);
    expect(marks['2026-11-13']).toEqual({ count: 2 });
  });

  it('marks the days of the neighbouring months that the grid shows, and no others', () => {
    const marks = marksFor([allDay(1, '2026-10-20', '2026-10-28'), allDay(2, '2026-12-05', '2026-12-20')], range);
    expect(Object.keys(marks).sort()).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-12-05', '2026-12-06']);
  });

  it('does not walk a very long activity beyond the grid', () => {
    const long = allDay(1, '2020-01-01', '2030-12-31');
    const marks = marksFor([long], range);
    expect(Object.keys(marks)).toHaveLength(42);
  });

  it('skips an activity whose start cannot be read', () => {
    const broken = { ...timed(1, '2026-11-10'), start_at: 'nonsense' };
    expect(marksFor([broken], range)).toEqual({});
  });
});

describe('the list of one day', () => {
  it('puts all-day activities first (the one that began earlier first), then the rest by start time', () => {
    const rows = [
      timed(1, '2026-11-12', '15:00', '16:00'),
      timed(2, '2026-11-12', '08:30', null),
      allDay(3, '2026-11-12'),
      timed(4, '2026-11-12', '11:00', '12:00'),
      allDay(5, '2026-11-10', '2026-11-13'),
    ];
    expect(activitiesOn(rows, '2026-11-12').map((a) => a.id)).toEqual([105, 103, 102, 104, 101]);
  });

  it('leaves out the activities of other days, and does not change the array it was given', () => {
    const rows = [timed(1, '2026-11-12'), timed(2, '2026-11-13')];
    const copy = [...rows];
    expect(activitiesOn(rows, '2026-11-13').map((a) => a.id)).toEqual([102]);
    expect(rows).toEqual(copy);
    expect(sortForDay(rows)).not.toBe(rows);
  });

  it('breaks a tie by id', () => {
    const rows = [timed(2, '2026-11-12', '09:00'), timed(1, '2026-11-12', '09:00')];
    expect(sortForDay(rows).map((a) => a.id)).toEqual([101, 102]);
  });
});
