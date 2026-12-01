import { NO_TITLE, dayCount, isWholeDays, rowTime, spokenRow, titleOf, whenText } from '../format';
import { entry } from '../testing/fixtures';

describe('the title', () => {
  it('is the entry\'s own, or "(No title)" when the website left it blank', () => {
    expect(titleOf(entry(1, '2026-11-10'))).toBe('Test Entry 01');
    expect(titleOf(entry(1, '2026-11-10', '09:00', '10:00', { title: '  ' }))).toBe(NO_TITLE);
    expect(spokenRow(entry(1, '2026-11-10', '09:00', '10:00', { title: '' }), '2026-11-10').startsWith('(No title), 09:00')).toBe(true);
  });
});

describe('the time of a row', () => {
  it('is a range, a start alone when there is no length, or "All day"', () => {
    expect(rowTime(entry(1, '2026-11-10', '09:00', '11:30'), '2026-11-10')).toBe('09:00 to 11:30');
    expect(rowTime(entry(2, '2026-11-10', '09:00', '09:00'), '2026-11-10')).toBe('09:00');
    expect(rowTime(entry(3, '2026-11-10', '00:00', '23:59'), '2026-11-10')).toBe('All day');
  });

  it('says "From", "All day" and "Until" along an entry that runs over several days', () => {
    const several = entry(4, '2026-11-18', '09:00', '17:00', {}, '2026-11-20');
    expect(rowTime(several, '2026-11-18')).toBe('From 09:00');
    expect(rowTime(several, '2026-11-19')).toBe('All day');
    expect(rowTime(several, '2026-11-20')).toBe('Until 17:00');
  });

  it('knows whole days: from 00:00 to 23:59, or to midnight of a later day', () => {
    expect(isWholeDays(entry(5, '2026-11-10', '00:00', '23:59'))).toBe(true);
    expect(isWholeDays(entry(6, '2026-11-10', '00:00', '00:00', {}, '2026-11-11'))).toBe(true);
    expect(isWholeDays(entry(7, '2026-11-10', '00:00', '00:00'))).toBe(false);
    expect(isWholeDays(entry(8, '2026-11-10', '08:00', '23:59'))).toBe(false);
  });
});

describe('when an entry is', () => {
  it('is the day and the time for one day', () => {
    expect(whenText(entry(1, '2026-11-22', '09:00', '11:00'))).toBe('Sun 22 Nov 2026, 09:00 to 11:00');
    expect(whenText(entry(2, '2026-11-22', '09:00', '09:00'))).toBe('Sun 22 Nov 2026, 09:00');
  });

  it('says all day for whole days, one or several', () => {
    expect(whenText(entry(3, '2026-11-22', '00:00', '23:59'))).toBe('Sun 22 Nov 2026, all day');
    expect(whenText(entry(4, '2026-11-22', '00:00', '23:59', {}, '2026-11-24'))).toBe('Sun 22 Nov to Tue 24 Nov, all day');
  });

  it('is both ends for an entry over several days with times', () => {
    expect(whenText(entry(5, '2026-11-22', '09:00', '11:00', {}, '2026-11-24'))).toBe('Sun 22 Nov, 09:00 to Tue 24 Nov, 11:00');
  });

  it('counts the days it covers', () => {
    expect(dayCount(entry(6, '2026-11-22'))).toBe(1);
    expect(dayCount(entry(7, '2026-11-22', '09:00', '11:00', {}, '2026-11-24'))).toBe(3);
  });
});

describe('what a screen reader hears for a row', () => {
  it('is the title, the time, the place and the colour by name', () => {
    expect(spokenRow(entry(1, '2026-11-22', '09:00', '10:00', { title: 'Test Meeting', location: 'Test Hall', color: '#d1403f' }), '2026-11-22')).toBe(
      'Test Meeting, 09:00 to 10:00, Test Hall, Red colour',
    );
  });

  it('leaves out the place when there is none, and the colour when it is not one of the eight', () => {
    expect(spokenRow(entry(2, '2026-11-22', '09:00', '10:00', { title: 'Test Meeting', location: '', color: '#123456' }), '2026-11-22')).toBe('Test Meeting, 09:00 to 10:00');
  });
});
