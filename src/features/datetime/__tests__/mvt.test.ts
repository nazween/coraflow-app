import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import * as mvt from '../mvt';

const MVT_FILE = path.join(__dirname, '..', 'mvt.ts');

/** 2026-11-22 14:05 in Maldives is 09:05 UTC. */
const NOW_UTC = Date.UTC(2026, 10, 22, 9, 5, 0);

afterEach(() => {
  jest.useRealTimers();
});

describe('toIso', () => {
  it('writes the Maldives offset and pads every number', () => {
    expect(mvt.toIso({ y: 2026, m: 11, d: 22, hh: 14, mm: 5 })).toBe('2026-11-22T14:05:00+05:00');
    expect(mvt.toIso({ y: 2026, m: 1, d: 3, hh: 0, mm: 0 })).toBe('2026-01-03T00:00:00+05:00');
    expect(mvt.toIso({ y: 2026, m: 1, d: 3 })).toBe('2026-01-03T00:00:00+05:00');
    expect(mvt.toIso({ y: 2026, m: 1, d: 3, hh: 23, mm: 59, ss: 7 })).toBe('2026-01-03T23:59:07+05:00');
  });

  it('refuses parts that are not a moment', () => {
    expect(() => mvt.toIso({ y: 2026, m: 13, d: 1 })).toThrow(RangeError);
    expect(() => mvt.toIso({ y: 2026, m: 2, d: 29 })).toThrow(RangeError);
    expect(() => mvt.toIso({ y: 2026, m: 2, d: 1, hh: 24 })).toThrow(RangeError);
    expect(() => mvt.toIso({ y: 2026, m: 2, d: 1, mm: 60 })).toThrow(RangeError);
    expect(() => mvt.toIso({ y: 2026, m: 1.5, d: 1 })).toThrow(RangeError);
  });
});

describe('parseIso', () => {
  it('reads the Maldives offset as it stands', () => {
    expect(mvt.parseIso('2026-11-22T14:05:00+05:00')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
  });

  it('moves any other offset to Maldives time', () => {
    expect(mvt.parseIso('2026-11-22T09:05:00Z')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
    expect(mvt.parseIso('2026-11-22T09:05:00+00:00')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
    expect(mvt.parseIso('2026-11-22T00:00:00-05:00')).toEqual({ y: 2026, m: 11, d: 22, hh: 10, mm: 0, ss: 0 });
    expect(mvt.parseIso('2026-11-22T23:30:00-05:00')).toEqual({ y: 2026, m: 11, d: 23, hh: 9, mm: 30, ss: 0 });
    expect(mvt.parseIso('2026-11-22T10:00:00+0530')).toEqual({ y: 2026, m: 11, d: 22, hh: 9, mm: 30, ss: 0 });
    expect(mvt.parseIso('2026-11-22T10:00:00+09')).toEqual({ y: 2026, m: 11, d: 22, hh: 6, mm: 0, ss: 0 });
    expect(mvt.parseIso('2026-11-22T22:00:00Z')).toEqual({ y: 2026, m: 11, d: 23, hh: 3, mm: 0, ss: 0 });
  });

  it('takes a text without an offset as Maldives time, and a date alone as midnight', () => {
    expect(mvt.parseIso('2026-11-22T14:05:00')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
    expect(mvt.parseIso('2026-11-22 14:05')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
    expect(mvt.parseIso('2026-11-22')).toEqual({ y: 2026, m: 11, d: 22, hh: 0, mm: 0, ss: 0 });
  });

  it('keeps the seconds and drops the fraction', () => {
    expect(mvt.parseIso('2026-11-22T14:05:09.987+05:00')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 9 });
  });

  it.each(['', 'abc', '2026-13-01T00:00:00+05:00', '2026-02-29', '2026-11-31', '2026-11-22T25:00:00+05:00', '2026-11-22T14:61:00', '2026-11-22T14:05:00+25:00', '22-11-2026', '2026-11-22T14'])(
    'answers null for %p',
    (text) => {
      expect(mvt.parseIso(text)).toBeNull();
    },
  );

  it('answers null for something that is not a text', () => {
    expect(mvt.parseIso(undefined as unknown as string)).toBeNull();
    expect(mvt.parseIso(5 as unknown as string)).toBeNull();
  });

  it('round-trips with toIso', () => {
    const parts = { y: 2027, m: 2, d: 28, hh: 23, mm: 55 };
    expect(mvt.parseIso(mvt.toIso(parts))).toEqual({ ...parts, ss: 0 });
  });
});

describe('ymd and fromYmd', () => {
  it('turns parts, texts, instants and Dates into the Maldives day', () => {
    expect(mvt.ymd({ y: 2026, m: 11, d: 22, hh: 14, mm: 5 })).toBe('2026-11-22');
    expect(mvt.ymd('2026-11-22T14:05:00+05:00')).toBe('2026-11-22');
    expect(mvt.ymd(NOW_UTC)).toBe('2026-11-22');
    expect(mvt.ymd(new Date(NOW_UTC))).toBe('2026-11-22');
    // 19:30 UTC is already the next day in Maldives.
    expect(mvt.ymd(Date.UTC(2026, 10, 22, 19, 30))).toBe('2026-11-23');
    expect(mvt.ymd('2026-11-22T23:30:00-05:00')).toBe('2026-11-23');
  });

  it('answers an empty text for something that is not a moment', () => {
    expect(mvt.ymd('nonsense')).toBe('');
    expect(mvt.ymd(null)).toBe('');
    expect(mvt.ymd(undefined)).toBe('');
    expect(mvt.ymd(Number.NaN)).toBe('');
    expect(mvt.ymd(new Date('x'))).toBe('');
    expect(mvt.ymd({ y: 2026, m: 2, d: 30 })).toBe('');
  });

  it('reads real dates only', () => {
    expect(mvt.fromYmd('2026-11-22')).toEqual({ y: 2026, m: 11, d: 22, hh: 0, mm: 0, ss: 0 });
    expect(mvt.fromYmd('2028-02-29')).toEqual({ y: 2028, m: 2, d: 29, hh: 0, mm: 0, ss: 0 });
    expect(mvt.fromYmd('2026-02-29')).toBeNull();
    expect(mvt.fromYmd('2026-4-9')).toBeNull();
    expect(mvt.fromYmd('2026-11-22T00:00:00+05:00')).toBeNull();
    expect(mvt.isValidYmd('2026-11-22')).toBe(true);
    expect(mvt.isValidYmd('2026-11-32')).toBe(false);
    expect(mvt.isValidYmd(5)).toBe(false);
  });

  it('writes years under 1000 with four digits', () => {
    expect(mvt.ymd({ y: 999, m: 1, d: 1 })).toBe('0999-01-01');
  });
});

describe('nowMvt and todayYmd', () => {
  it('give the Maldives wall clock of the real clock, which a test can fake', () => {
    jest.useFakeTimers({ now: NOW_UTC });
    expect(mvt.nowMvt()).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
    expect(mvt.todayYmd()).toBe('2026-11-22');
    jest.setSystemTime(Date.UTC(2026, 10, 22, 19, 30));
    expect(mvt.nowMvt()).toEqual({ y: 2026, m: 11, d: 23, hh: 0, mm: 30, ss: 0 });
    expect(mvt.todayYmd()).toBe('2026-11-23');
  });

  it('feeds straight into toIso', () => {
    jest.useFakeTimers({ now: NOW_UTC });
    expect(mvt.toIso(mvt.nowMvt())).toBe('2026-11-22T14:05:00+05:00');
  });
});

describe('epoch conversion', () => {
  it('goes both ways', () => {
    expect(mvt.toEpochMs('2026-11-22T14:05:00+05:00')).toBe(NOW_UTC);
    expect(mvt.fromEpochMs(NOW_UTC)).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
    expect(mvt.fromEpochMs(Number.NaN)).toBeNull();
    expect(() => mvt.toEpochMs('nope')).toThrow(RangeError);
  });
});

describe('addDays', () => {
  it('moves across months, years and leap days, keeping the time of day', () => {
    expect(mvt.addDays('2026-11-22', 1)).toMatchObject({ y: 2026, m: 11, d: 23 });
    expect(mvt.addDays('2026-11-30', 1)).toMatchObject({ y: 2026, m: 12, d: 1 });
    expect(mvt.addDays('2026-12-31', 1)).toMatchObject({ y: 2027, m: 1, d: 1 });
    expect(mvt.addDays('2027-01-01', -1)).toMatchObject({ y: 2026, m: 12, d: 31 });
    expect(mvt.addDays('2028-02-28', 1)).toMatchObject({ y: 2028, m: 2, d: 29 });
    expect(mvt.addDays('2026-02-28', 1)).toMatchObject({ y: 2026, m: 3, d: 1 });
    expect(mvt.addDays('2026-11-22', 400)).toMatchObject({ y: 2027, m: 12, d: 27 });
    expect(mvt.addDays('2026-11-22T14:05:00+05:00', 7)).toEqual({ y: 2026, m: 11, d: 29, hh: 14, mm: 5, ss: 0 });
    expect(mvt.addDays('2026-11-22', 0)).toMatchObject({ y: 2026, m: 11, d: 22 });
  });

  it('does not lose or gain an hour on the days other countries change their clocks', () => {
    expect(mvt.addDays('2026-03-07T12:00:00+05:00', 1)).toMatchObject({ d: 8, hh: 12 });
    expect(mvt.addDays('2026-10-31T12:00:00+05:00', 1)).toMatchObject({ d: 1, m: 11, hh: 12 });
  });

  it('refuses a bad date or a fraction of a day', () => {
    expect(() => mvt.addDays('nope', 1)).toThrow(RangeError);
    expect(() => mvt.addDays('2026-11-22', 1.5)).toThrow(RangeError);
  });
});

describe('addMonths', () => {
  it('keeps the day when it exists and the last day when it does not', () => {
    expect(mvt.addMonths('2026-11-22', 1)).toMatchObject({ y: 2026, m: 12, d: 22 });
    expect(mvt.addMonths('2026-01-31', 1)).toMatchObject({ y: 2026, m: 2, d: 28 });
    expect(mvt.addMonths('2028-01-31', 1)).toMatchObject({ y: 2028, m: 2, d: 29 });
    expect(mvt.addMonths('2026-03-31', -1)).toMatchObject({ y: 2026, m: 2, d: 28 });
    expect(mvt.addMonths('2026-12-15', 1)).toMatchObject({ y: 2027, m: 1, d: 15 });
    expect(mvt.addMonths('2026-01-15', -1)).toMatchObject({ y: 2025, m: 12, d: 15 });
    expect(mvt.addMonths('2026-01-15', -13)).toMatchObject({ y: 2024, m: 12, d: 15 });
    expect(mvt.addMonths('2026-01-15', 12)).toMatchObject({ y: 2027, m: 1, d: 15 });
    expect(mvt.addMonths('2026-11-22T14:05:00+05:00', 2)).toEqual({ y: 2027, m: 1, d: 22, hh: 14, mm: 5, ss: 0 });
  });

  it('refuses a fraction of a month', () => {
    expect(() => mvt.addMonths('2026-11-22', 0.5)).toThrow(RangeError);
  });
});

describe('isSameDay, isSameMonth and comparisons', () => {
  it('compares Maldives days, not the zone of the text', () => {
    expect(mvt.isSameDay('2026-11-22T00:00:00+05:00', '2026-11-22T23:59:00+05:00')).toBe(true);
    expect(mvt.isSameDay('2026-11-22T23:59:00+05:00', '2026-11-23T00:00:00+05:00')).toBe(false);
    // 19:30 UTC on the 22nd is 00:30 on the 23rd in Maldives.
    expect(mvt.isSameDay('2026-11-22T19:30:00Z', '2026-11-23')).toBe(true);
    expect(mvt.isSameDay('2026-11-22', 'nope')).toBe(false);
    expect(mvt.isSameDay(null, null)).toBe(false);
    expect(mvt.isSameMonth('2026-11-01', '2026-11-30')).toBe(true);
    expect(mvt.isSameMonth('2026-11-30', '2026-12-01')).toBe(false);
  });

  it('orders moments, days and counts days', () => {
    expect(mvt.compareDays('2026-11-22T23:00:00+05:00', '2026-11-22T01:00:00+05:00')).toBe(0);
    expect(mvt.compareDays('2026-11-21', '2026-11-22')).toBe(-1);
    expect(mvt.compareDays('2026-11-23', '2026-11-22')).toBe(1);
    expect(mvt.compareMoments('2026-11-22T14:05:00+05:00', '2026-11-22T09:05:00Z')).toBe(0);
    expect(mvt.compareMoments('2026-11-22T14:06:00+05:00', '2026-11-22T09:05:00Z')).toBe(1);
    expect(mvt.diffDays('2026-11-22', '2026-12-02')).toBe(10);
    expect(mvt.diffDays('2026-12-02T23:00:00+05:00', '2026-11-22T01:00:00+05:00')).toBe(-10);
    expect(mvt.clampYmd('2026-11-01', '2026-11-05', '2026-11-20')).toBe('2026-11-05');
    expect(mvt.clampYmd('2026-11-30', '2026-11-05', '2026-11-20')).toBe('2026-11-20');
    expect(mvt.clampYmd('2026-11-10', '2026-11-05', '2026-11-20')).toBe('2026-11-10');
    expect(mvt.clampYmd('2026-11-10')).toBe('2026-11-10');
  });
});

describe('startOfMonth, startOfWeek and weekdayOf', () => {
  it('finds the first of the month and the first of the week', () => {
    expect(mvt.startOfMonth('2026-11-22T14:05:00+05:00')).toEqual({ y: 2026, m: 11, d: 1, hh: 0, mm: 0, ss: 0 });
    expect(mvt.weekdayOf('2026-11-22')).toBe(0);
    expect(mvt.weekdayOf('2026-11-23')).toBe(1);
    expect(mvt.weekdayOf('2024-02-29')).toBe(4);
    // Monday-first weeks: Sunday the 22nd belongs to the week of Monday the 16th.
    expect(mvt.ymd(mvt.startOfWeek('2026-11-22'))).toBe('2026-11-16');
    expect(mvt.ymd(mvt.startOfWeek('2026-11-23'))).toBe('2026-11-23');
    expect(mvt.ymd(mvt.startOfWeek('2026-11-22', 0))).toBe('2026-11-22');
  });
});

describe('monthMatrix', () => {
  it('is six rows of seven days, Monday first, with the neighbouring months muted', () => {
    const grid = mvt.monthMatrix(2026, 11);
    expect(grid).toHaveLength(6);
    for (const row of grid) expect(row).toHaveLength(7);
    // 1 November 2026 is a Sunday, so the first row starts on Monday 26 October.
    expect(grid[0][0]).toMatchObject({ ymd: '2026-10-26', inMonth: false, weekday: 1 });
    expect(grid[0][6]).toMatchObject({ ymd: '2026-11-01', inMonth: true, weekday: 0 });
    expect(grid[5][6]).toMatchObject({ ymd: '2026-12-06', inMonth: false, weekday: 0 });
    const days = grid.flat();
    expect(days.filter((cell) => cell.inMonth)).toHaveLength(30);
    expect(days.filter((cell) => cell.inMonth).map((cell) => cell.d)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    // Every day follows the one before it.
    for (let i = 1; i < days.length; i += 1) expect(mvt.diffDays(days[i - 1].ymd, days[i].ymd)).toBe(1);
  });

  it('can start the week on Sunday or Saturday', () => {
    expect(mvt.monthMatrix(2026, 11, 0)[0][0]).toMatchObject({ ymd: '2026-11-01', inMonth: true, weekday: 0 });
    expect(mvt.monthMatrix(2026, 11, 6)[0][0]).toMatchObject({ ymd: '2026-10-31', inMonth: false, weekday: 6 });
  });

  it('keeps six rows when the month fits in four, five or six', () => {
    // February 2027 starts on a Monday and has 28 days: exactly four rows, the other two are March.
    const feb = mvt.monthMatrix(2027, 2);
    expect(feb[0][0]).toMatchObject({ ymd: '2027-02-01', inMonth: true });
    expect(feb[4][0]).toMatchObject({ ymd: '2027-03-01', inMonth: false });
    expect(feb.flat().filter((cell) => cell.inMonth)).toHaveLength(28);
    // August 2026 starts on a Saturday and has 31 days: six rows are all needed.
    const aug = mvt.monthMatrix(2026, 8);
    expect(aug[5].some((cell) => cell.inMonth)).toBe(true);
    expect(aug.flat().filter((cell) => cell.inMonth)).toHaveLength(31);
  });

  it('crosses a year', () => {
    const jan = mvt.monthMatrix(2027, 1);
    expect(jan[0][0]).toMatchObject({ ymd: '2026-12-28', inMonth: false });
    expect(jan.flat().filter((cell) => cell.inMonth)).toHaveLength(31);
  });

  it('refuses a month that does not exist', () => {
    expect(() => mvt.monthMatrix(2026, 0)).toThrow(RangeError);
    expect(() => mvt.monthMatrix(2026, 13)).toThrow(RangeError);
    expect(() => mvt.monthMatrix(2026, 11, 7)).toThrow(RangeError);
  });

  it('gives the letters for the head of the grid', () => {
    expect(mvt.weekdayLetters()).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    expect(mvt.weekdayLetters(0)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
  });
});

describe('formats', () => {
  it('writes the day, the long day, the time and the month', () => {
    expect(mvt.formatDay('2026-11-22')).toBe('Sun 22 Nov');
    expect(mvt.formatDay('2026-11-01T14:05:00+05:00')).toBe('Sun 1 Nov');
    expect(mvt.formatDate('2026-11-22')).toBe('Sun 22 Nov 2026');
    expect(mvt.formatLong('2026-11-22')).toBe('Sunday, 22 November 2026');
    expect(mvt.formatLong('2027-03-03')).toBe('Wednesday, 3 March 2027');
    expect(mvt.formatTime('2026-11-22T14:05:00+05:00')).toBe('14:05');
    expect(mvt.formatTime('2026-11-22T00:00:00+05:00')).toBe('00:00');
    expect(mvt.formatTime('2026-11-22T09:05:00Z')).toBe('14:05');
    expect(mvt.formatDateTime('2026-11-22T14:05:00+05:00')).toBe('Sun 22 Nov 2026, 14:05');
    expect(mvt.formatMonth('2026-11-22')).toBe('November 2026');
    expect(mvt.timeText(7, 5)).toBe('07:05');
  });

  it('answers an empty text for something that is not a moment', () => {
    for (const fn of [mvt.formatDay, mvt.formatDate, mvt.formatLong, mvt.formatTime, mvt.formatDateTime, mvt.formatMonth]) {
      expect(fn('nope')).toBe('');
      expect(fn(null)).toBe('');
      expect(fn(undefined)).toBe('');
    }
  });

  it('reads and writes a time of day', () => {
    expect(mvt.parseTime('14:05')).toEqual({ hh: 14, mm: 5 });
    expect(mvt.parseTime('7:05')).toEqual({ hh: 7, mm: 5 });
    expect(mvt.parseTime('24:00')).toBeNull();
    expect(mvt.parseTime('12:60')).toBeNull();
    expect(mvt.parseTime('14:05:59')).toEqual({ hh: 14, mm: 5 });
    expect(mvt.parseTime('1405')).toBeNull();
    expect(mvt.parseTime(null)).toBeNull();
    expect(mvt.combineIso('2026-11-22', '14:05')).toBe('2026-11-22T14:05:00+05:00');
    expect(mvt.combineIso('2026-11-22', 'x')).toBeNull();
    expect(mvt.minuteOfDay('2026-11-22T14:05:00+05:00')).toBe(14 * 60 + 5);
  });
});

describe('formatRange', () => {
  it('shows a start alone', () => {
    expect(mvt.formatRange('2026-11-22T14:05:00+05:00', null)).toBe('Sun 22 Nov, 14:05');
    expect(mvt.formatRange('2026-11-22T14:05:00+05:00')).toBe('Sun 22 Nov, 14:05');
    expect(mvt.formatRange('2026-11-22T14:05:00+05:00', 'nope')).toBe('Sun 22 Nov, 14:05');
  });

  it('shows the same day once', () => {
    expect(mvt.formatRange('2026-11-22T14:05:00+05:00', '2026-11-22T16:00:00+05:00')).toBe('Sun 22 Nov, 14:05 to 16:00');
    expect(mvt.formatRange('2026-11-22T14:05:00+05:00', '2026-11-22T14:05:00+05:00')).toBe('Sun 22 Nov, 14:05');
  });

  it('shows both days when they differ', () => {
    expect(mvt.formatRange('2026-11-22T14:05:00+05:00', '2026-11-23T09:00:00+05:00')).toBe('Sun 22 Nov, 14:05 to Mon 23 Nov, 09:00');
  });

  it('shows dates alone without a time', () => {
    expect(mvt.formatRange('2026-11-22', '2026-11-24')).toBe('Sun 22 Nov to Tue 24 Nov');
    expect(mvt.formatRange('2026-11-22', '2026-11-22')).toBe('Sun 22 Nov');
    expect(mvt.formatRange('2026-11-22', null)).toBe('Sun 22 Nov');
  });

  it('adds the year only when the ends are in different years', () => {
    expect(mvt.formatRange('2026-12-29T10:00:00+05:00', '2027-01-02T10:00:00+05:00')).toBe(
      'Tue 29 Dec 2026, 10:00 to Sat 2 Jan 2027, 10:00',
    );
  });

  it('answers an empty text for a start that is not a moment', () => {
    expect(mvt.formatRange('nope', '2026-11-22')).toBe('');
    expect(mvt.formatRange(null, null)).toBe('');
  });
});

describe('durationLabel and minutesLabel', () => {
  it('says how long a span is', () => {
    expect(mvt.durationLabel('2026-11-22T14:00:00+05:00', '2026-11-22T14:45:00+05:00')).toBe('45 min');
    expect(mvt.durationLabel('2026-11-22T14:00:00+05:00', '2026-11-22T15:00:00+05:00')).toBe('1 h');
    expect(mvt.durationLabel('2026-11-22T14:00:00+05:00', '2026-11-22T15:30:00+05:00')).toBe('1 h 30 min');
    expect(mvt.durationLabel('2026-11-22T14:00:00+05:00', '2026-11-22T14:00:00+05:00')).toBe('0 min');
    expect(mvt.durationLabel('2026-11-22T14:00:00+05:00', '2026-11-25T14:00:00+05:00')).toBe('3 days');
    expect(mvt.durationLabel('2026-11-22T14:00:00+05:00', '2026-11-23T17:30:00+05:00')).toBe('1 day 3 h');
    expect(mvt.durationLabel('2026-11-22T14:00:00+05:00', '2026-11-22T10:00:00Z')).toBe('1 h');
  });

  it('counts the days themselves for two dates', () => {
    expect(mvt.durationLabel('2026-11-22', '2026-11-22')).toBe('1 day');
    expect(mvt.durationLabel('2026-11-22', '2026-11-24')).toBe('3 days');
  });

  it('is empty for a span that makes no sense', () => {
    expect(mvt.durationLabel('2026-11-22T15:00:00+05:00', '2026-11-22T14:00:00+05:00')).toBe('');
    expect(mvt.durationLabel('nope', '2026-11-22')).toBe('');
    expect(mvt.durationLabel('2026-11-22', null)).toBe('');
  });

  it('formats minutes on their own', () => {
    expect(mvt.minutesLabel(0)).toBe('0 min');
    expect(mvt.minutesLabel(59)).toBe('59 min');
    expect(mvt.minutesLabel(60)).toBe('1 h');
    expect(mvt.minutesLabel(135)).toBe('2 h 15 min');
    expect(mvt.minutesLabel(24 * 60)).toBe('1 day');
    expect(mvt.minutesLabel(2 * 24 * 60 + 4 * 60 + 30)).toBe('2 days 4 h');
    expect(mvt.minutesLabel(-1)).toBe('');
    expect(mvt.minutesLabel(Number.NaN)).toBe('');
  });
});

describe('the rules of this file', () => {
  const source = readFileSync(MVT_FILE, 'utf8')
    // The header comment names what is forbidden; only the code is checked.
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it.each([
    ['Date#getHours and the other zone-bound getters', /\.get(Hours|Minutes|Seconds|Milliseconds|Date|Day|Month|FullYear|Year|TimezoneOffset)\s*\(/],
    ['the zone-bound setters', /\.set(Hours|Minutes|Seconds|Milliseconds|Date|Month|FullYear|Year)\s*\(/],
    ['toLocale methods', /toLocale\w*\s*\(/],
    ['Intl', /\bIntl\b/],
    ['toString of a Date', /\.toString\s*\(\s*\)/],
    ['a Date made from local parts', /new Date\(\s*[\w.]+\s*,/],
    ['Date.parse', /Date\.parse/],
    ['an import', /^\s*import\s/m],
  ])('does not use %s', (_name, pattern) => {
    expect(source).not.toMatch(pattern);
  });
});

/**
 * The same calls in several phone time zones. A Jest test cannot change the zone of its own process, so a plain Node child
 * loads mvt.ts (Node strips the types), sets TZ itself and prints the answers. They must be identical in every zone and
 * must equal the expected values below.
 */
const BATTERY = String.raw`(m) => {
  const real = Date.now;
  const out = {};
  const clocks = [Date.UTC(2026, 10, 22, 9, 5, 0), Date.UTC(2026, 10, 22, 19, 30, 0), Date.UTC(2026, 2, 8, 7, 30, 0), Date.UTC(2026, 10, 1, 6, 30, 0)];
  out.now = clocks.map((t) => { Date.now = () => t; return [m.toIso(m.nowMvt()), m.todayYmd()]; });
  Date.now = real;
  out.ymdOfDate = [new Date(Date.UTC(2026, 10, 22, 19, 30)), new Date(Date.UTC(2026, 10, 22, 18, 59, 59))].map((d) => m.ymd(d));
  out.parse = ['2026-11-22T14:05:00+05:00', '2026-11-22T09:05:00Z', '2026-11-22T23:30:00-05:00', '2026-03-08T02:30:00-05:00', '2026-11-22T14:05'].map((s) => m.toIso(m.parseIso(s)));
  out.days = [['2026-11-22T14:05:00+05:00', 1], ['2026-03-07T12:00:00+05:00', 1], ['2026-10-31T12:00:00+05:00', 1], ['2026-12-31', 1], ['2028-02-28', 1]].map(([s, n]) => m.toIso(m.addDays(s, n)));
  out.months = [['2026-01-31', 1], ['2026-11-22', 3], ['2026-03-31', -1]].map(([s, n]) => m.ymd(m.addMonths(s, n)));
  out.same = [m.isSameDay('2026-11-22T19:30:00Z', '2026-11-23'), m.isSameDay('2026-11-22T18:59:00Z', '2026-11-23')];
  out.matrix = m.monthMatrix(2026, 11).flat().map((c) => c.ymd + (c.inMonth ? '*' : ''));
  out.matrixSunday = m.monthMatrix(2026, 3, 0).flat().slice(0, 8).map((c) => c.ymd);
  out.formats = [m.formatDay('2026-11-22'), m.formatLong('2026-11-22'), m.formatTime('2026-11-22T09:05:00Z'), m.formatDate(Date.UTC(2026, 10, 22, 19, 30)), m.formatMonth('2026-03-08')];
  out.range = [m.formatRange('2026-11-22T14:05:00+05:00', '2026-11-23T09:00:00+05:00'), m.formatRange('2026-11-22', '2026-11-24'), m.durationLabel('2026-03-07T20:00:00+05:00', '2026-03-08T22:30:00+05:00')];
  out.weekday = [m.weekdayOf('2026-11-22'), m.weekdayOf(Date.UTC(2026, 10, 22, 19, 30))];
  return out;
}`;

const EXPECTED = {
  now: [
    ['2026-11-22T14:05:00+05:00', '2026-11-22'],
    ['2026-11-23T00:30:00+05:00', '2026-11-23'],
    ['2026-03-08T12:30:00+05:00', '2026-03-08'],
    ['2026-11-01T11:30:00+05:00', '2026-11-01'],
  ],
  ymdOfDate: ['2026-11-23', '2026-11-22'],
  parse: [
    '2026-11-22T14:05:00+05:00',
    '2026-11-22T14:05:00+05:00',
    '2026-11-23T09:30:00+05:00',
    '2026-03-08T12:30:00+05:00',
    '2026-11-22T14:05:00+05:00',
  ],
  days: [
    '2026-11-23T14:05:00+05:00',
    '2026-03-08T12:00:00+05:00',
    '2026-11-01T12:00:00+05:00',
    '2027-01-01T00:00:00+05:00',
    '2028-02-29T00:00:00+05:00',
  ],
  months: ['2026-02-28', '2027-02-22', '2026-02-28'],
  same: [true, false],
  weekday: [0, 1],
};

// Not every zone below is far from Maldives; these are the three of the task plus a half-hour zone and a southern one that is
// ahead of Maldives on the other side of the date line.
const ZONES = ['UTC', 'Asia/Tokyo', 'America/New_York', 'Asia/Kolkata', 'Pacific/Auckland'];

function runIn(zone: string): { offset: number; results: Record<string, unknown> } {
  const url = pathToFileURL(MVT_FILE).href;
  const script = `
    process.env.TZ = ${JSON.stringify(zone)};
    const m = await import(${JSON.stringify(url)});
    const battery = ${BATTERY};
    console.log(JSON.stringify({ offset: new Date(Date.UTC(2026, 6, 1)).getTimezoneOffset(), results: battery(m) }));
  `;
  const run = spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', '--input-type=module', '-e', script], {
    encoding: 'utf8',
    timeout: 20000,
  });
  if (run.status !== 0) throw new Error(`Node failed for ${zone}: ${run.stderr || run.error}`);
  return JSON.parse(run.stdout.trim().split('\n').pop() as string);
}

describe('the same answers in every phone time zone', () => {
  const inProcess = (new Function(`return ${BATTERY}`)() as (m: typeof mvt) => Record<string, unknown>)(mvt);

  it('gives the expected values here', () => {
    expect(inProcess).toMatchObject(EXPECTED);
  });

  describe.each(ZONES)('with the phone set to %s', (zone) => {
    const { offset, results } = runIn(zone);

    it('really ran in that zone', () => {
      // The offset of 1 July, so New York is on summer time and Auckland on winter time.
      const expectedOffsets: Record<string, number> = { UTC: 0, 'Asia/Tokyo': -540, 'America/New_York': 240, 'Asia/Kolkata': -330, 'Pacific/Auckland': -720 };
      expect(offset).toBe(expectedOffsets[zone]);
    });

    it('gives the expected values', () => {
      expect(results).toMatchObject(EXPECTED);
    });

    it('gives exactly what it gives here', () => {
      expect(results).toEqual(inProcess);
    });
  });
});
