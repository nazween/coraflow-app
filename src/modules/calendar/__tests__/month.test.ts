import { MAX_RANGE_DAYS, coversDay, entriesOn, firstDayOf, firstOfMonth, gridRange, inGrid, lastDayOf, marksFor, monthOf } from '../month';
import { entry } from '../testing/fixtures';

describe('the range a month grid asks the server for', () => {
  it('is the 42 days of the grid, Monday first, so the dots of the neighbouring days are right too', () => {
    // 1 November 2026 is a Sunday: the grid starts on Monday 26 October and ends on Sunday 6 December.
    expect(gridRange('2026-11-01')).toEqual({ from: '2026-10-26', to: '2026-12-06' });
    // A month that starts on a Monday has no days before it.
    expect(gridRange('2026-06-15')).toEqual({ from: '2026-06-01', to: '2026-07-12' });
    expect(gridRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-03-14' });
  });

  it('never asks for more than the 92 days the server answers', () => {
    for (let month = 1; month <= 12; month += 1) {
      const range = gridRange(`2026-${String(month).padStart(2, '0')}-01`);
      expect(range).not.toBeNull();
      const days = (Date.parse(`${range!.to}T00:00:00Z`) - Date.parse(`${range!.from}T00:00:00Z`)) / 86_400_000;
      expect(days).toBe(41);
      expect(days + 1).toBeLessThanOrEqual(MAX_RANGE_DAYS);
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

describe('the days an entry covers', () => {
  it('is its own day for an entry inside one day', () => {
    const one = entry(1, '2026-11-10', '09:00', '11:00');
    expect(firstDayOf(one)).toBe('2026-11-10');
    expect(lastDayOf(one)).toBe('2026-11-10');
    expect(coversDay(one, '2026-11-10')).toBe(true);
    expect(coversDay(one, '2026-11-11')).toBe(false);
  });

  it('runs from the first day to the last for an entry over several days', () => {
    const several = entry(2, '2026-11-18', '00:00', '23:59', {}, '2026-11-20');
    expect(lastDayOf(several)).toBe('2026-11-20');
    for (const day of ['2026-11-18', '2026-11-19', '2026-11-20']) expect(coversDay(several, day)).toBe(true);
    expect(coversDay(several, '2026-11-17')).toBe(false);
    expect(coversDay(several, '2026-11-21')).toBe(false);
  });

  it('does not spill onto the next day when an entry ends at exactly midnight', () => {
    const late = entry(3, '2026-11-10', '20:00', '00:00', {}, '2026-11-11');
    expect(lastDayOf(late)).toBe('2026-11-10');
    // An entry with no length that sits on midnight is still its own day.
    expect(lastDayOf(entry(4, '2026-11-10', '00:00', '00:00'))).toBe('2026-11-10');
  });

  it('is the first day alone when the end is not after the start', () => {
    const odd = entry(5, '2026-11-10', '09:00', '09:00', { ends_at: '2026-11-08T09:00:00+05:00' });
    expect(lastDayOf(odd)).toBe('2026-11-10');
  });

  it('reads the Maldives day, not the phone zone', () => {
    // 23:30 in Maldives is 18:30 UTC the same day, and 00:30 in Maldives is 19:30 UTC the day before.
    expect(firstDayOf(entry(6, '2026-11-10', '23:30', '23:45'))).toBe('2026-11-10');
    expect(firstDayOf(entry(7, '2026-11-10', '00:30', '01:00'))).toBe('2026-11-10');
  });
});

describe('the dots of a month', () => {
  it('counts the entries of a day and keeps their colours in list order', () => {
    const marks = marksFor([
      entry(1, '2026-11-10', '09:00', '10:00', { color: '#3788d8' }),
      entry(2, '2026-11-10', '11:00', '12:00', { color: '#d1403f' }),
      entry(3, '2026-11-12'),
    ]);
    expect(marks['2026-11-10']).toEqual({ count: 2, colors: ['#3788d8', '#d1403f'] });
    expect(marks['2026-11-12']).toEqual({ count: 1, colors: ['#3788d8'] });
    expect(marks['2026-11-11']).toBeUndefined();
  });

  it('marks every day a multi-day entry covers, in its own colour', () => {
    const marks = marksFor([entry(1, '2026-11-18', '00:00', '23:59', { color: '#8754c4' }, '2026-11-20')]);
    expect(Object.keys(marks).sort()).toEqual(['2026-11-18', '2026-11-19', '2026-11-20']);
    expect(marks['2026-11-19']).toEqual({ count: 1, colors: ['#8754c4'] });
  });

  it('keeps to the days of the range, and does not walk a record that spans years', () => {
    const range = { from: '2026-10-26', to: '2026-12-06' };
    const long = entry(1, '2026-01-01', '00:00', '23:59', {}, '2029-12-31');
    const marks = marksFor([long, entry(2, '2027-01-05'), entry(3, '2026-10-20', '09:00', '10:00', {}, '2026-10-24')], range);
    expect(Object.keys(marks)).toHaveLength(42);
    expect(marks['2026-10-26']).toBeDefined();
    expect(marks['2026-12-06']).toBeDefined();
    expect(marks['2026-12-07']).toBeUndefined();
  });

  it('turns a colour the website stored badly into the default blue', () => {
    const marks = marksFor([entry(1, '2026-11-10', '09:00', '10:00', { color: 'red' })]);
    expect(marks['2026-11-10'].colors).toEqual(['#3788d8']);
  });
});

describe('the entries of a day', () => {
  it('are in start order, and an entry that began on an earlier day comes first', () => {
    const rows = [
      entry(1, '2026-11-10', '15:00', '16:00'),
      entry(2, '2026-11-09', '00:00', '23:59', {}, '2026-11-11'),
      entry(3, '2026-11-10', '09:00', '10:00'),
      entry(4, '2026-11-12'),
    ];
    expect(entriesOn(rows, '2026-11-10').map((row) => row.id)).toEqual([102, 103, 101]);
    expect(entriesOn(rows, '2026-11-13')).toEqual([]);
  });

  it('does not change the array it is given', () => {
    const rows = [entry(1, '2026-11-10', '15:00'), entry(2, '2026-11-10', '09:00')];
    entriesOn(rows, '2026-11-10');
    expect(rows.map((row) => row.id)).toEqual([101, 102]);
  });
});
