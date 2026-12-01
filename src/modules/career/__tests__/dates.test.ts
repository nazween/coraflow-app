import { displayToValue, isIsoDate, isoToDisplay, maldivesToday, maskDateInput } from '../dates';

describe('isIsoDate', () => {
  it('accepts a real date and refuses an impossible or unfinished one', () => {
    expect(isIsoDate('2026-11-23')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('23-11-2026')).toBe(false);
    expect(isIsoDate('')).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
});

describe('maldivesToday', () => {
  it('uses the Maldives day (UTC+5), not the phone zone', () => {
    // 20:00 UTC on 22 November is already 01:00 on the 23rd in the Maldives.
    expect(maldivesToday(Date.UTC(2026, 10, 22, 20, 0, 0))).toBe('2026-11-23');
    expect(maldivesToday(Date.UTC(2026, 10, 22, 18, 59, 59))).toBe('2026-11-22');
  });
});

describe('the DD-MM-YYYY mask', () => {
  it('shows hyphens as digits are typed and never more than eight digits', () => {
    expect(maskDateInput('2')).toBe('2');
    expect(maskDateInput('23')).toBe('23');
    expect(maskDateInput('231')).toBe('23-1');
    expect(maskDateInput('2311')).toBe('23-11');
    expect(maskDateInput('23112')).toBe('23-11-2');
    expect(maskDateInput('231120261234')).toBe('23-11-2026');
    expect(maskDateInput('ab23/11x2026')).toBe('23-11-2026');
  });

  it('turns a complete real date into ISO and keeps anything else as typed', () => {
    expect(displayToValue('23112026')).toBe('2026-11-23');
    expect(displayToValue('23-11-2026')).toBe('2026-11-23');
    expect(displayToValue('')).toBe('');
    expect(displayToValue('2311')).toBe('23-11');
    expect(displayToValue('31022026')).toBe('31-02-2026');
  });

  it('shows an ISO date as DD-MM-YYYY and leaves partial text alone', () => {
    expect(isoToDisplay('2026-11-23')).toBe('23-11-2026');
    expect(isoToDisplay('23-1')).toBe('23-1');
    expect(isoToDisplay('')).toBe('');
  });
});
