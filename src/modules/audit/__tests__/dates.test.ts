import {
  AUDIT_DATETIME_FORMAT,
  auditDate,
  auditDateTime,
  auditDay,
  auditDuration,
  auditInstant,
  auditIso,
  auditTime,
  auditYmd,
  isAuditPast,
  parseAuditDate,
  toAuditDate,
  toAuditDateTime,
  zoneOf,
} from '../dates';

describe('reading the gateway dates', () => {
  it('reads "Y-m-d H:i:s" as the wall clock of the resort, which is Maldives time', () => {
    expect(parseAuditDate('2026-11-22 14:05:09')).toMatchObject({ y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 9 });
    expect(auditIso('2026-11-22 14:05:09')).toBe('2026-11-22T14:05:09+05:00');
    expect(AUDIT_DATETIME_FORMAT).toBe('Y-m-d H:i:s');
  });

  it('formats in Maldives time, whatever zone the phone is set to', () => {
    expect(auditDateTime('2026-11-22 14:05:00')).toBe('Sun 22 Nov, 14:05');
    expect(auditDay('2026-11-22 14:05:00')).toBe('Sun 22 Nov');
    expect(auditDate('2026-11-22 14:05:00')).toBe('Sun 22 Nov 2026');
    expect(auditTime('2026-11-22 14:05:00')).toBe('14:05');
    expect(auditYmd('2026-11-22 14:05:00')).toBe('2026-11-22');
  });

  it('keeps a time just before midnight on its own day', () => {
    expect(auditDateTime('2026-11-22 23:59:59')).toBe('Sun 22 Nov, 23:59');
    expect(auditYmd('2026-11-22 23:59:59')).toBe('2026-11-22');
    expect(auditDateTime('2026-11-23 00:00:00')).toBe('Mon 23 Nov, 00:00');
  });

  it('moves a time just before midnight across the day when meta.tz says the server wrote it in another zone', () => {
    // 23:59 UTC on the 22nd is 04:59 on the 23rd in Maldives (UTC+5).
    expect(auditDateTime('2026-11-22 23:59:59', 'UTC')).toBe('Mon 23 Nov, 04:59');
    expect(auditYmd('2026-11-22 23:59:59', 'UTC')).toBe('2026-11-23');
    expect(auditIso('2026-11-22 23:59:59', 'UTC')).toBe('2026-11-23T04:59:59+05:00');
    // 20:00 at UTC-3 is 04:00 the next day in Maldives.
    expect(auditDateTime('2026-12-31 20:00:00', '-03:00')).toBe('Fri 1 Jan, 04:00');
  });

  it('reads the zone from the answer meta, and Maldives when it says nothing', () => {
    expect(zoneOf({ tz: 'UTC' })).toBe('UTC');
    expect(zoneOf({ tz: 'Indian/Maldives' })).toBe('Indian/Maldives');
    expect(zoneOf({})).toBeUndefined();
    expect(zoneOf({ tz: '' })).toBeUndefined();
    expect(zoneOf({ tz: 7 })).toBeUndefined();
    expect(zoneOf(null)).toBeUndefined();
    expect(auditDateTime('2026-11-22 23:59:59', zoneOf({ tz: 'Indian/Maldives' }))).toBe('Sun 22 Nov, 23:59');
  });

  it('treats a day alone as that day, with no time, whatever the zone', () => {
    expect(auditDay('2026-11-22')).toBe('Sun 22 Nov');
    expect(auditTime('2026-11-22')).toBe('');
    expect(auditDateTime('2026-11-22')).toBe('Sun 22 Nov');
    expect(auditDay('2026-11-22', 'UTC')).toBe('Sun 22 Nov');
  });

  it('gives null and an empty text for what it cannot read, never "Invalid Date"', () => {
    for (const bad of ['', 'not a date', '2026-02-30 10:00:00', '2026-13-01', null, undefined, 42, {}]) {
      expect(parseAuditDate(bad)).toBeNull();
      expect(auditIso(bad)).toBeNull();
      expect(auditInstant(bad)).toBeNull();
      expect(auditDateTime(bad)).toBe('');
      expect(auditDay(bad)).toBe('');
    }
  });
});

describe('comparing with the clock', () => {
  const NOW = Date.parse('2026-11-22T12:00:00+05:00');

  it('knows a moment that has passed', () => {
    expect(isAuditPast('2026-11-22 11:59:59', undefined, NOW)).toBe(true);
    expect(isAuditPast('2026-11-22 12:00:01', undefined, NOW)).toBe(false);
    expect(isAuditPast('2026-11-23 09:00:00', undefined, NOW)).toBe(false);
  });

  it('counts a day alone as over only when its day is over', () => {
    expect(isAuditPast('2026-11-22', undefined, NOW)).toBe(false);
    expect(isAuditPast('2026-11-21', undefined, NOW)).toBe(true);
  });

  it('is false for a text it cannot read', () => {
    expect(isAuditPast('soon', undefined, NOW)).toBe(false);
    expect(isAuditPast(null, undefined, NOW)).toBe(false);
  });

  it('reads the clock in the zone the answer names', () => {
    // 07:30 UTC on the 22nd is 12:30 in Maldives, so it is after 12:00 Maldives; 06:30 UTC is 11:30, before it.
    expect(isAuditPast('2026-11-22 06:30:00', 'UTC', NOW)).toBe(true);
    expect(isAuditPast('2026-11-22 07:30:00', 'UTC', NOW)).toBe(false);
    expect(auditInstant('2026-11-22 07:00:00', 'UTC')).toBe(Date.parse('2026-11-22T07:00:00Z'));
  });
});

describe('durations', () => {
  it('writes seconds, minutes, and hours with minutes', () => {
    expect(auditDuration(30)).toBe('30 s');
    expect(auditDuration(60)).toBe('1 min');
    expect(auditDuration(42 * 60 + 10)).toBe('42 min');
    expect(auditDuration(3600)).toBe('1 h 00 min');
    expect(auditDuration(3600 + 5 * 60)).toBe('1 h 05 min');
    expect(auditDuration('125')).toBe('2 min');
  });

  it('gives nothing for what is not a duration', () => {
    for (const bad of [null, undefined, '', 'x', -1, NaN]) expect(auditDuration(bad)).toBe('');
  });
});

describe('writing the gateway dates', () => {
  it('writes a moment and a day in Maldives time', () => {
    const moment = Date.parse('2026-11-22T14:05:09+05:00');
    expect(toAuditDateTime(moment)).toBe('2026-11-22 14:05:09');
    expect(toAuditDate(moment)).toBe('2026-11-22');
    // 20:00 UTC is 01:00 the next day in Maldives.
    expect(toAuditDateTime(Date.parse('2026-11-22T20:00:00Z'))).toBe('2026-11-23 01:00:00');
  });

  it('throws for something that is not a moment, like the date kit', () => {
    expect(() => toAuditDateTime('nonsense')).toThrow(RangeError);
  });
});
