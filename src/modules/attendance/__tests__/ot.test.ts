/**
 * Overtime parity with the server (acceptance 11). The expected values were read from the portal's own
 * `AttendanceSheetBuilder::otMinutes` and `parseHoursMinutes` (the local clone, run on 2026-11-24), not worked out by hand.
 */
import {
  asHours,
  asTime,
  autoOtHours,
  effectiveOtMinutes,
  formatHoursMinutes,
  isOtHoursValid,
  otMinutes,
  parseHoursMinutes,
} from '../sheets/ot';

describe('otMinutes (AttendanceSheetBuilder::otMinutes)', () => {
  it.each([
    ['09:00', '10:30', 90],
    ['22:00', '02:00', 240], // across midnight
    ['18:00', '18:00', null], // the same time twice is no overtime
    ['23:59', '00:00', 1],
    ['00:00', '23:59', 1439],
    ['9:00', '10:00', null], // not a 24-hour HH:MM
    ['24:00', '01:00', null],
    ['09:00', '', null],
  ])('%s to %s is %s', (start, end, expected) => {
    expect(otMinutes(start, end)).toBe(expected);
  });

  it('is nothing when a time is missing', () => {
    expect(otMinutes(null, '10:00')).toBeNull();
    expect(otMinutes('10:00', undefined)).toBeNull();
  });
});

describe('parseHoursMinutes (AttendanceSheetBuilder::parseHoursMinutes)', () => {
  it.each([
    ['1:15', 75],
    ['01:15', 75],
    ['0:00', 0],
    ['23:59', 1439],
    ['  2:05 ', 125],
    ['24:00', null],
    ['1:75', null],
    ['', null],
    ['123', null],
    ['1.30', null],
    ['12:5', null],
  ])('%j is %s', (text, expected) => {
    expect(parseHoursMinutes(text)).toBe(expected);
  });
});

describe('the five cases of a day (what the sheet shows before the server answers)', () => {
  it('1. works the hours out from the OT start and end: 18:00 to 20:30 is 2:30', () => {
    expect(autoOtHours('18:00', '20:30')).toBe('2:30');
    expect(effectiveOtMinutes(null, '18:00', '20:30')).toBe(150);
  });

  it('2. crosses midnight: 22:00 to 02:00 is 4:00', () => {
    expect(autoOtHours('22:00', '02:00')).toBe('4:00');
  });

  it('3. is nothing for the same start and end, or with one of them missing', () => {
    expect(autoOtHours('18:00', '18:00')).toBe('');
    expect(autoOtHours('18:00', null)).toBe('');
    expect(effectiveOtMinutes(null, '18:00', null)).toBeNull();
  });

  it('4. lets typed hours win over the two times, as the server does', () => {
    expect(effectiveOtMinutes('1:15', '18:00', '20:30')).toBe(75);
    expect(effectiveOtMinutes('01:15', null, null)).toBe(75);
  });

  it('5. reads typed zero as no overtime (the server stores `0 ?: null`), even with a start and end', () => {
    expect(effectiveOtMinutes('0:00', '18:00', '20:30')).toBeNull();
    // Typed text the server cannot read falls back to the two times (the server refuses it first: see isOtHoursValid).
    expect(effectiveOtMinutes('24:00', '18:00', '20:30')).toBe(150);
  });
});

describe('formatting what a person types (the page\'s asTime and asHours)', () => {
  it('reads times: 930, 0930, 9.30 and 9:30 all mean 09:30', () => {
    for (const typed of ['930', '0930', '9.30', '9:30']) expect(asTime(typed)).toBe('09:30');
    expect(asTime('25:00')).toBe('25:00');
    expect(asTime(' abc ')).toBe('abc');
  });

  it('reads hours: 130 is 1:30, zero is empty, text that is not hours stays as typed', () => {
    expect(asHours('130')).toBe('1:30');
    expect(asHours('1.05')).toBe('1:05');
    expect(asHours('0')).toBe('');
    expect(asHours('0:00')).toBe('');
    expect(asHours('24:00')).toBe('24:00');
    expect(asHours('abc')).toBe('abc');
  });

  it('says whether typed hours can be sent', () => {
    expect(isOtHoursValid('')).toBe(true);
    expect(isOtHoursValid('1:30')).toBe(true);
    expect(isOtHoursValid('130')).toBe(true);
    expect(isOtHoursValid('0:00')).toBe(true);
    expect(isOtHoursValid('24:00')).toBe(false);
    expect(isOtHoursValid('1:75')).toBe(false);
    expect(isOtHoursValid('abc')).toBe(false);
  });

  it('writes minutes as h:mm, and nothing for none', () => {
    expect(formatHoursMinutes(125)).toBe('2:05');
    expect(formatHoursMinutes(0)).toBe('');
    expect(formatHoursMinutes(null)).toBe('');
  });
});
