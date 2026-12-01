import {
  compareMonths,
  currentMonth,
  currentPeriodMonth,
  dayOfPeriod,
  daysInPeriod,
  isCurrentPeriod,
  isMonthKey,
  monthBounds,
  monthKey,
  monthLabel,
  parseMonthKey,
  periodBounds,
  periodCaption,
  periodLabel,
  periodOf,
  shiftMonth,
  shiftPeriod,
} from '../period';

/** A Maldives wall clock as the text the helpers read: no offset means Maldives time. */
const mvt = (text: string) => text;

describe('currentPeriodMonth', () => {
  it('names a period after the month whose 20th ends it', () => {
    expect(currentPeriodMonth(mvt('2026-11-05'))).toBe('2026-11');
    expect(currentPeriodMonth(mvt('2026-11-19T12:00:00'))).toBe('2026-11');
  });

  it('keeps the 20th in the running month and moves the 21st to the next one', () => {
    expect(currentPeriodMonth(mvt('2026-11-20T23:59:59'))).toBe('2026-11');
    expect(currentPeriodMonth(mvt('2026-11-21T00:00:00'))).toBe('2026-12');
    expect(currentPeriodMonth(mvt('2026-11-30'))).toBe('2026-12');
  });

  it('crosses the year end in both directions', () => {
    expect(currentPeriodMonth(mvt('2026-12-20'))).toBe('2026-12');
    expect(currentPeriodMonth(mvt('2026-12-21'))).toBe('2027-01');
    expect(currentPeriodMonth(mvt('2026-12-31T23:59:59'))).toBe('2027-01');
    expect(currentPeriodMonth(mvt('2027-01-01'))).toBe('2027-01');
    expect(currentPeriodMonth(mvt('2027-01-20'))).toBe('2027-01');
    expect(currentPeriodMonth(mvt('2027-01-21'))).toBe('2027-02');
  });

  it('works on the Maldives day, not the UTC day, for an instant', () => {
    // 2026-11-20 20:00 UTC is 2026-11-21 01:00 in Maldives: already the next period.
    expect(currentPeriodMonth(Date.UTC(2026, 10, 20, 20, 0, 0))).toBe('2026-12');
    // 2026-11-20 18:59 UTC is 2026-11-20 23:59 in Maldives: still this one.
    expect(currentPeriodMonth(Date.UTC(2026, 10, 20, 18, 59, 59))).toBe('2026-11');
    expect(currentPeriodMonth(new Date(Date.UTC(2026, 11, 31, 19, 30)))).toBe('2027-01');
  });

  it('reads the real clock when no moment is given', () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) });
    try {
      expect(currentPeriodMonth()).toBe('2026-12');
      expect(currentMonth()).toBe('2026-11');
    } finally {
      jest.useRealTimers();
    }
  });

  it('throws for something that is not a moment', () => {
    expect(() => currentPeriodMonth('tomorrow')).toThrow(RangeError);
  });

  it('periodOf is the same question asked about a day', () => {
    expect(periodOf('2026-02-21')).toBe('2026-03');
    expect(periodOf('2026-02-20')).toBe('2026-02');
  });
});

describe('periodBounds', () => {
  it('runs from the 21st of the month before to the 20th of the named month', () => {
    expect(periodBounds('2026-12')).toEqual({ start: '2026-11-21', end: '2026-12-20' });
    expect(periodBounds('2026-11')).toEqual({ start: '2026-10-21', end: '2026-11-20' });
  });

  it('crosses the year end', () => {
    expect(periodBounds('2027-01')).toEqual({ start: '2026-12-21', end: '2027-01-20' });
    expect(periodBounds('2026-01')).toEqual({ start: '2025-12-21', end: '2026-01-20' });
  });

  it('rejects what is not a month', () => {
    for (const bad of ['', '2026', '2026-13', '2026-00', '2026-1', '26-11', '2026-11-01', 'abc']) {
      expect(() => periodBounds(bad)).toThrow(RangeError);
    }
  });

  it('holds every day of the year exactly once, and the end of one period is the day before the next starts', () => {
    let month = '2026-01';
    let total = 0;
    for (let i = 0; i < 12; i += 1) {
      const next = shiftPeriod(month, 1);
      const here = periodBounds(month);
      const after = periodBounds(next);
      expect(currentPeriodMonth(here.start)).toBe(month);
      expect(currentPeriodMonth(here.end)).toBe(month);
      // The day after this period's 20th is the 21st that opens the next.
      expect(after.start.slice(8)).toBe('21');
      expect(after.start.slice(0, 7)).toBe(here.end.slice(0, 7));
      total += daysInPeriod(month);
      month = next;
    }
    expect(total).toBe(365);
  });
});

describe('periodLabel', () => {
  it('writes "21 Nov – 20 Dec" with an en dash', () => {
    expect(periodLabel('2026-12')).toBe('21 Nov – 20 Dec');
    expect(periodLabel('2026-12')).toContain('–');
  });

  it('crosses the year end, with the years on request', () => {
    expect(periodLabel('2027-01')).toBe('21 Dec – 20 Jan');
    expect(periodLabel('2027-01', { year: true })).toBe('21 Dec 2026 – 20 Jan 2027');
    expect(periodLabel('2026-12', { year: true })).toBe('21 Nov 2026 – 20 Dec 2026');
  });

  it('is empty for text that is not a month', () => {
    expect(periodLabel('')).toBe('');
    expect(periodLabel('soon')).toBe('');
  });
});

describe('daysInPeriod and dayOfPeriod', () => {
  it('counts both ends of the period', () => {
    expect(daysInPeriod('2026-12')).toBe(30); // 21 to 30 Nov is 10 days, 1 to 20 Dec is 20
    expect(daysInPeriod('2026-11')).toBe(31); // 21 to 31 Oct is 11 days, 1 to 20 Nov is 20
    expect(daysInPeriod('2026-03')).toBe(28); // 21 to 28 Feb is 8 days, 1 to 20 Mar is 20
    expect(daysInPeriod('2028-03')).toBe(29); // a leap year adds the 29th of February
    expect(daysInPeriod('2027-01')).toBe(31);
  });

  it('numbers the days from 1 on the 21st', () => {
    expect(dayOfPeriod('2026-11-21')).toBe(1);
    expect(dayOfPeriod('2026-11-22')).toBe(2); // the mockup's "day 2 of 30"
    expect(dayOfPeriod('2026-11-30')).toBe(10);
    expect(dayOfPeriod('2026-12-01')).toBe(11);
    expect(dayOfPeriod('2026-12-20')).toBe(30);
  });

  it('counts the 20th as the last day and the 21st as the first of the next', () => {
    expect(dayOfPeriod('2026-11-20')).toBe(daysInPeriod('2026-11'));
    expect(dayOfPeriod('2026-11-21')).toBe(1);
  });

  it('counts across the year end', () => {
    expect(dayOfPeriod('2026-12-31')).toBe(11);
    expect(dayOfPeriod('2027-01-01')).toBe(12);
    expect(dayOfPeriod('2027-01-20')).toBe(31);
  });

  it('counts within another period when one is named', () => {
    expect(dayOfPeriod('2026-11-22', '2026-11')).toBe(daysInPeriod('2026-11') + 2);
    expect(dayOfPeriod('2026-11-01', '2026-12')).toBeLessThan(1);
  });

  it('uses the Maldives day of an instant and the real clock by default', () => {
    expect(dayOfPeriod(Date.UTC(2026, 10, 20, 20, 0, 0))).toBe(1);
    jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) });
    try {
      expect(dayOfPeriod()).toBe(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('periodCaption and isCurrentPeriod', () => {
  const now = '2026-11-22T09:05:00';

  it('says which day of the running period it is', () => {
    expect(periodCaption('2026-12', now)).toBe('This period · day 2 of 30');
    expect(isCurrentPeriod('2026-12', now)).toBe(true);
  });

  it('says Closed for an earlier period and Not started for a later one', () => {
    expect(periodCaption('2026-11', now)).toBe('Closed');
    expect(periodCaption('2027-01', now)).toBe('Not started');
    expect(isCurrentPeriod('2026-11', now)).toBe(false);
  });

  it('says nothing for text that is not a month', () => {
    expect(periodCaption('x', now)).toBe('');
  });
});

describe('months', () => {
  it('recognises "YYYY-MM" and nothing else', () => {
    expect(isMonthKey('2026-11')).toBe(true);
    expect(isMonthKey('2026-1')).toBe(false);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey('2026-11-01')).toBe(false);
    expect(isMonthKey(202611)).toBe(false);
    expect(parseMonthKey('2026-11')).toEqual({ y: 2026, m: 11 });
    expect(parseMonthKey('nope')).toBeNull();
    expect(monthKey(2026, 3)).toBe('2026-03');
  });

  it('steps across the year end in both directions', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-11', -12)).toBe('2025-11');
    expect(shiftMonth('2026-11', 0)).toBe('2026-11');
    expect(() => shiftMonth('bad', 1)).toThrow(RangeError);
  });

  it('compares months', () => {
    expect(compareMonths('2026-11', '2026-12')).toBe(-1);
    expect(compareMonths('2027-01', '2026-12')).toBe(1);
    expect(compareMonths('2026-11', '2026-11')).toBe(0);
  });

  it('writes the label and the bounds', () => {
    expect(monthLabel('2026-11')).toBe('November 2026');
    expect(monthLabel('x')).toBe('');
    expect(monthBounds('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(monthBounds('2027-02')).toEqual({ start: '2027-02-01', end: '2027-02-28' });
  });

  it('takes the calendar month of a moment in Maldives time', () => {
    expect(currentMonth('2026-11-30T23:00:00')).toBe('2026-11');
    // 20:00 UTC on the 30th is already 01:00 on 1 December in Maldives.
    expect(currentMonth(Date.UTC(2026, 10, 30, 20, 0, 0))).toBe('2026-12');
  });
});
