import {
  ageOn,
  daysBetween,
  displayToValue,
  expiresInWords,
  expiryState,
  isIsoDate,
  isoToDisplay,
  latestBirthDate,
  maldivesToday,
  maskDateInput,
} from '../dates';

describe('isIsoDate', () => {
  it.each([
    ['2026-11-23', true],
    ['2024-02-29', true],
    ['2026-02-29', false],
    ['2026-13-01', false],
    ['2026-00-10', false],
    ['2026-11-31', false],
    ['23-11-2026', false],
    ['', false],
    ['2026-1-1', false],
  ])('%s is %s', (text, expected) => {
    expect(isIsoDate(text)).toBe(expected);
  });

  it('refuses what is not text', () => {
    expect(isIsoDate(null)).toBe(false);
    expect(isIsoDate(20261123)).toBe(false);
  });
});

describe('maldivesToday', () => {
  it('is the Maldives day, five hours ahead of UTC', () => {
    expect(maldivesToday(Date.UTC(2026, 10, 22, 18, 59))).toBe('2026-11-22');
    expect(maldivesToday(Date.UTC(2026, 10, 22, 19, 0))).toBe('2026-11-23');
    expect(maldivesToday(Date.UTC(2026, 11, 31, 20, 0))).toBe('2027-01-01');
  });
});

describe('daysBetween, ageOn, latestBirthDate', () => {
  it('counts whole days in both directions', () => {
    expect(daysBetween('2026-11-23', '2026-12-23')).toBe(30);
    expect(daysBetween('2026-11-23', '2026-11-23')).toBe(0);
    expect(daysBetween('2026-11-23', '2026-11-20')).toBe(-3);
    expect(daysBetween('2026-11-23', 'soon')).toBeNull();
  });

  it('works out the age on a day', () => {
    expect(ageOn('1990-11-24', '2026-11-23')).toBe(35);
    expect(ageOn('1990-11-23', '2026-11-23')).toBe(36);
    expect(ageOn('bad', '2026-11-23')).toBeNull();
  });

  it('gives the latest birth date for a minimum age', () => {
    expect(latestBirthDate('2026-11-23', 13)).toBe('2013-11-23');
    // 29 February has no twin in a common year: the text still orders correctly against real dates.
    expect(latestBirthDate('2028-02-29', 13) >= '2015-02-28').toBe(true);
    expect('2015-03-01' > latestBirthDate('2028-02-29', 13)).toBe(true);
  });
});

describe('the DD-MM-YYYY input', () => {
  it('shows an ISO date as the person reads it', () => {
    expect(isoToDisplay('2026-11-23')).toBe('23-11-2026');
    expect(isoToDisplay('23-1')).toBe('23-1');
    expect(isoToDisplay('')).toBe('');
  });

  it('adds the hyphens only when the next digit is typed', () => {
    expect(maskDateInput('2')).toBe('2');
    expect(maskDateInput('23')).toBe('23');
    expect(maskDateInput('231')).toBe('23-1');
    expect(maskDateInput('2311')).toBe('23-11');
    expect(maskDateInput('23112')).toBe('23-11-2');
    expect(maskDateInput('23112026')).toBe('23-11-2026');
    // Backspace from "23-1" gives "23-", which is "23": no automatic hyphen holds the cursor.
    expect(maskDateInput('23-')).toBe('23');
  });

  it('drops letters and extra digits', () => {
    expect(maskDateInput('ab23/11/2026999')).toBe('23-11-2026');
  });

  it('gives the form an ISO date only for a complete, real date', () => {
    expect(displayToValue('23-11-2026')).toBe('2026-11-23');
    expect(displayToValue('31-02-2026')).toBe('31-02-2026');
    expect(displayToValue('23-11-20')).toBe('23-11-20');
    expect(displayToValue('')).toBe('');
    expect(displayToValue('abc')).toBe('');
  });
});

describe('expiry', () => {
  const today = '2026-11-23';

  it('warns within 30 days, today included', () => {
    expect(expiryState('2026-11-23', today)).toEqual({ kind: 'soon', days: 0 });
    expect(expiryState('2026-12-23', today)).toEqual({ kind: 'soon', days: 30 });
    expect(expiryState('2026-12-24', today)).toEqual({ kind: 'ok', days: 31 });
  });

  it('says when it has passed, or when there is no date', () => {
    expect(expiryState('2026-11-22', today)).toEqual({ kind: 'expired', days: 1 });
    expect(expiryState(null, today)).toEqual({ kind: 'none' });
    expect(expiryState('not a date', today)).toEqual({ kind: 'none' });
  });

  it('writes the pill words', () => {
    expect(expiresInWords(0)).toBe('Expires today');
    expect(expiresInWords(1)).toBe('Expires in 1 day');
    expect(expiresInWords(12)).toBe('Expires in 12 days');
  });
});
