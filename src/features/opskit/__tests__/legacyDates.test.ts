import {
  isLegacyDateOnly,
  legacyDate,
  legacyDay,
  legacyDayTime,
  legacyTime,
  legacyToIso,
  legacyYmd,
  parseLegacy,
  toLegacyDate,
  toLegacyDateTime,
  zoneOffsetMinutes,
} from '../legacyDates';

describe('parseLegacy', () => {
  it('reads "Y-m-d H:i:s" as the wall clock in Maldives', () => {
    expect(parseLegacy('2026-11-22 14:05:09')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 9 });
  });

  it('reads "Y-m-d" as that day at 00:00', () => {
    expect(parseLegacy('2026-11-22')).toEqual({ y: 2026, m: 11, d: 22, hh: 0, mm: 0, ss: 0 });
  });

  it('accepts a time without seconds and ignores spaces around the text', () => {
    expect(parseLegacy(' 2026-11-22 08:30 ')).toEqual({ y: 2026, m: 11, d: 22, hh: 8, mm: 30, ss: 0 });
  });

  it('keeps a time just before midnight on its own day', () => {
    expect(parseLegacy('2026-11-22 23:59:59')).toEqual({ y: 2026, m: 11, d: 22, hh: 23, mm: 59, ss: 59 });
    expect(legacyDayTime('2026-11-22 23:59:59')).toBe('Sun 22 Nov, 23:59');
    expect(legacyYmd('2026-11-22 23:59:59')).toBe('2026-11-22');
    expect(legacyDayTime('2026-11-23 00:00:00')).toBe('Mon 23 Nov, 00:00');
  });

  it('moves a time given in another zone to Maldives time', () => {
    // 20:00 UTC on the 22nd is 01:00 on the 23rd in Maldives.
    expect(parseLegacy('2026-11-22 20:00:00', 'UTC')).toEqual({ y: 2026, m: 11, d: 23, hh: 1, mm: 0, ss: 0 });
    expect(legacyDayTime('2026-11-22 20:00:00', 'UTC')).toBe('Mon 23 Nov, 01:00');
    expect(legacyToIso('2026-11-22 09:00:00', '+05:30')).toBe('2026-11-22T08:30:00+05:00');
    expect(legacyToIso('2026-11-22 14:05:00', 300)).toBe('2026-11-22T14:05:00+05:00');
  });

  it('does not move a day alone, whatever the zone', () => {
    expect(parseLegacy('2026-11-22', 'UTC')).toEqual({ y: 2026, m: 11, d: 22, hh: 0, mm: 0, ss: 0 });
    expect(parseLegacy('2026-11-22', '-0300')).toEqual({ y: 2026, m: 11, d: 22, hh: 0, mm: 0, ss: 0 });
  });

  it('reads an ISO moment by its own offset', () => {
    expect(parseLegacy('2026-11-22T09:05:00Z')).toEqual({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 });
  });

  it.each([
    '',
    '   ',
    'tomorrow',
    '22/11/2026',
    '2026-11-31',
    '2026-02-30 10:00:00',
    '2026-11-22 25:00:00',
    '2026-11-22 12:60:00',
    '2026-13-01',
    null,
    undefined,
    20261122,
    {},
  ])('gives null for %p', (bad) => {
    expect(parseLegacy(bad)).toBeNull();
  });
});

describe('the formatters', () => {
  it('write the day and the time in Maldives time', () => {
    expect(legacyDay('2026-11-22 14:05:00')).toBe('Sun 22 Nov');
    expect(legacyDate('2026-11-22 14:05:00')).toBe('Sun 22 Nov 2026');
    expect(legacyTime('2026-11-22 14:05:00')).toBe('14:05');
    expect(legacyDayTime('2026-11-22 14:05:00')).toBe('Sun 22 Nov, 14:05');
    expect(legacyYmd('2026-11-22 14:05:00')).toBe('2026-11-22');
  });

  it('show a day alone without a time', () => {
    expect(isLegacyDateOnly('2026-11-22')).toBe(true);
    expect(isLegacyDateOnly('2026-11-22 00:00:00')).toBe(false);
    expect(isLegacyDateOnly('2026-02-30')).toBe(false);
    expect(legacyTime('2026-11-22')).toBe('');
    expect(legacyDayTime('2026-11-22')).toBe('Sun 22 Nov');
    expect(legacyToIso('2026-11-22')).toBe('2026-11-22T00:00:00+05:00');
  });

  it('give an empty text, never "Invalid Date", for what they cannot read', () => {
    for (const bad of ['', 'nope', null, undefined, '2026-02-30']) {
      expect(legacyDay(bad)).toBe('');
      expect(legacyDate(bad)).toBe('');
      expect(legacyTime(bad)).toBe('');
      expect(legacyDayTime(bad)).toBe('');
      expect(legacyYmd(bad)).toBe('');
      expect(legacyToIso(bad)).toBeNull();
    }
  });
});

describe('zoneOffsetMinutes', () => {
  it('takes Maldives time unless told otherwise', () => {
    expect(zoneOffsetMinutes()).toBe(300);
    expect(zoneOffsetMinutes(null)).toBe(300);
    expect(zoneOffsetMinutes('Indian/Maldives')).toBe(300);
    expect(zoneOffsetMinutes('MVT')).toBe(300);
    expect(zoneOffsetMinutes('Europe/Nowhere')).toBe(300);
  });

  it('knows UTC and offset texts', () => {
    expect(zoneOffsetMinutes('UTC')).toBe(0);
    expect(zoneOffsetMinutes('gmt')).toBe(0);
    expect(zoneOffsetMinutes('Z')).toBe(0);
    expect(zoneOffsetMinutes('+05:30')).toBe(330);
    expect(zoneOffsetMinutes('-0300')).toBe(-180);
    expect(zoneOffsetMinutes('+05')).toBe(300);
    expect(zoneOffsetMinutes(-120)).toBe(-120);
  });

  it('ignores an offset that cannot exist', () => {
    expect(zoneOffsetMinutes('+25:00')).toBe(300);
    expect(zoneOffsetMinutes('+05:75')).toBe(300);
    expect(zoneOffsetMinutes(99999)).toBe(300);
    expect(zoneOffsetMinutes(Number.NaN)).toBe(300);
  });
});

describe('writing the gateway form', () => {
  it('writes "Y-m-d H:i:s" in Maldives time', () => {
    expect(toLegacyDateTime('2026-11-22T14:05:09+05:00')).toBe('2026-11-22 14:05:09');
    expect(toLegacyDateTime(Date.UTC(2026, 10, 22, 20, 0, 0))).toBe('2026-11-23 01:00:00');
    expect(toLegacyDateTime({ y: 2026, m: 1, d: 2, hh: 3, mm: 4, ss: 5 })).toBe('2026-01-02 03:04:05');
  });

  it('writes the Maldives day as "Y-m-d"', () => {
    expect(toLegacyDate(Date.UTC(2026, 10, 22, 20, 0, 0))).toBe('2026-11-23');
    expect(toLegacyDate('2026-11-22 08:00:00')).toBe('2026-11-22');
  });

  it('reads back what it wrote', () => {
    const text = toLegacyDateTime('2026-11-22T23:59:59+05:00');
    expect(parseLegacy(text)).toEqual({ y: 2026, m: 11, d: 22, hh: 23, mm: 59, ss: 59 });
  });

  it('throws for what is not a moment', () => {
    expect(() => toLegacyDateTime('later')).toThrow(RangeError);
    expect(() => toLegacyDate('later')).toThrow(RangeError);
  });
});
