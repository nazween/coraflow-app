import { isSameSpot, movedActivity, moveToDay, moveToMoment } from '../move';
import { allDay, timed } from '../testing/fixtures';

describe('moving to a day (a drop on the grid)', () => {
  it('keeps the time of day and the length of a timed activity', () => {
    const body = moveToDay(timed(1, '2026-11-12', '14:30', '16:00'), '2026-11-20');
    expect(body).toEqual({ start: '2026-11-20T14:30:00+05:00', end: '2026-11-20T16:00:00+05:00', all_day: false });
  });

  it('sends no end for a timed activity that has none', () => {
    expect(moveToDay(timed(1, '2026-11-12', '14:30', null), '2026-11-13')).toEqual({ start: '2026-11-13T14:30:00+05:00', all_day: false });
  });

  it('keeps the length of a timed activity that runs over midnight', () => {
    const night = { ...timed(1, '2026-11-12', '22:00', null), end_at: '2026-11-13T02:00:00+05:00' };
    expect(moveToDay(night, '2026-11-30')).toEqual({ start: '2026-11-30T22:00:00+05:00', end: '2026-12-01T02:00:00+05:00', all_day: false });
  });

  it('sends all_day with the same number of days for an all-day activity; end is the LAST day, inclusive', () => {
    expect(moveToDay(allDay(1, '2026-11-12'), '2026-11-20')).toEqual({
      start: '2026-11-20T00:00:00+05:00',
      end: '2026-11-20T00:00:00+05:00',
      all_day: true,
    });
    expect(moveToDay(allDay(2, '2026-11-12', '2026-11-14'), '2026-11-28')).toEqual({
      start: '2026-11-28T00:00:00+05:00',
      end: '2026-11-30T00:00:00+05:00',
      all_day: true,
    });
  });

  it('carries a multi-day all-day activity across a month end', () => {
    expect(moveToDay(allDay(1, '2026-11-12', '2026-11-14'), '2026-11-29')?.end).toBe('2026-12-01T00:00:00+05:00');
  });

  it('is null for a day that is not a day, or an activity with no readable start', () => {
    expect(moveToDay(timed(1, '2026-11-12'), 'nonsense')).toBeNull();
    expect(moveToDay({ ...timed(1, '2026-11-12'), start_at: 'nonsense' }, '2026-11-13')).toBeNull();
  });
});

describe('moving to a moment (the "Move to..." sheet)', () => {
  it('starts a timed activity at the chosen moment and keeps its duration', () => {
    const body = moveToMoment(timed(1, '2026-11-12', '09:00', '11:30'), '2026-11-15T16:45:00+05:00');
    expect(body).toEqual({ start: '2026-11-15T16:45:00+05:00', end: '2026-11-15T19:15:00+05:00', all_day: false });
  });

  it('reads a moment in another offset as the same moment, written in Maldives time', () => {
    const body = moveToMoment(timed(1, '2026-11-12', '09:00', null), '2026-11-15T10:00:00Z');
    expect(body).toEqual({ start: '2026-11-15T15:00:00+05:00', all_day: false });
  });

  it('counts only the day for an all-day activity', () => {
    expect(moveToMoment(allDay(1, '2026-11-12', '2026-11-13'), '2026-11-20T16:45:00+05:00')).toEqual({
      start: '2026-11-20T00:00:00+05:00',
      end: '2026-11-21T00:00:00+05:00',
      all_day: true,
    });
  });

  it('is null for something that is not a moment', () => {
    expect(moveToMoment(timed(1, '2026-11-12'), '')).toBeNull();
  });
});

describe('the same spot', () => {
  it('is the same start for a timed activity and the same first day for an all-day one', () => {
    expect(isSameSpot(timed(1, '2026-11-12', '09:00'), '2026-11-12T09:00:00+05:00')).toBe(true);
    expect(isSameSpot(timed(1, '2026-11-12', '09:00'), '2026-11-12T04:00:00Z')).toBe(true);
    expect(isSameSpot(timed(1, '2026-11-12', '09:00'), '2026-11-12T09:05:00+05:00')).toBe(false);
    expect(isSameSpot(allDay(1, '2026-11-12', '2026-11-13'), '2026-11-12T00:00:00+05:00')).toBe(true);
    expect(isSameSpot(allDay(1, '2026-11-12'), '2026-11-13')).toBe(false);
  });
});

describe('the activity as a move leaves it', () => {
  it('shows a timed move as sent', () => {
    const moved = movedActivity(timed(1, '2026-11-12', '09:00', '10:00'), { start: '2026-11-20T09:00:00+05:00', end: '2026-11-20T10:00:00+05:00', all_day: false });
    expect(moved).toMatchObject({ start_at: '2026-11-20T09:00:00+05:00', end_at: '2026-11-20T10:00:00+05:00', is_all_day: false });
  });

  it('shows an all-day move from its first day to the end of its last day', () => {
    const moved = movedActivity(allDay(1, '2026-11-12', '2026-11-13'), { start: '2026-11-20T00:00:00+05:00', end: '2026-11-21T00:00:00+05:00', all_day: true });
    expect(moved).toMatchObject({ start_at: '2026-11-20T00:00:00+05:00', end_at: '2026-11-21T23:59:59+05:00', is_all_day: true });
  });

  it('turns a timed activity into an all-day one when the body says so, and keeps everything else', () => {
    const base = timed(1, '2026-11-12', '09:00', '10:00', { title: 'Keep me', track_attendance: true });
    const moved = movedActivity(base, { start: '2026-11-13T00:00:00+05:00', all_day: true });
    expect(moved).toMatchObject({ title: 'Keep me', track_attendance: true, is_all_day: true, end_at: '2026-11-13T23:59:59+05:00' });
  });
});
