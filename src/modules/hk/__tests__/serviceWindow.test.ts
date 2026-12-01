/**
 * Y-APP-07: the moment the service window of My rooms is known to change (`nextServiceBoundary`). The screen reads the rooms again just
 * after it, so "Evening service opens at 16:00" does not stay on a screen that was left open past 16:00.
 */
import { nextServiceBoundary } from '../rooms/hooks';
import { parseService, type Service } from '../schemas';

const DAY = '2026-11-26';
const at = (time: string) => Date.parse(`${DAY}T${time}:00+05:00`);
const midnight = () => Date.parse('2026-11-27T00:00:00+05:00');

function windowOf(overrides: Record<string, unknown> = {}): Service {
  return parseService({
    slot: 'morning',
    date: DAY,
    lock_time: '17:00',
    evening_opens_at: '16:00',
    service_day_end_time: '22:00',
    service_day_ended: false,
    morning_locked: false,
    evening_open: false,
    slots: { morning: { open: true, reason: null }, evening: { open: false, reason: 'Evening service opens at 16:00' } },
    ...overrides,
  });
}

describe('nextServiceBoundary', () => {
  it('is the opening of the evening while the morning is the service of the day', () => {
    expect(nextServiceBoundary(windowOf(), at('09:00'))).toBe(at('16:00'));
  });

  it('is the morning lock once the evening is open', () => {
    expect(nextServiceBoundary(windowOf({ evening_open: true }), at('16:30'))).toBe(at('17:00'));
  });

  it('is the end of the service day once the morning is locked and the evening is open', () => {
    expect(nextServiceBoundary(windowOf({ evening_open: true, morning_locked: true, slot: 'evening' }), at('17:30'))).toBe(at('22:00'));
  });

  it('is midnight, which starts the next service day, once the day has ended', () => {
    const ended = windowOf({ evening_open: false, morning_locked: true, service_day_ended: true, slot: 'evening' });
    expect(nextServiceBoundary(ended, at('22:30'))).toBe(midnight());
  });

  it('is the earliest of the boundaries that are still ahead, whatever the order of the times', () => {
    const odd = windowOf({ lock_time: '15:30', evening_opens_at: '16:00', service_day_end_time: '21:00' });
    expect(nextServiceBoundary(odd, at('09:00'))).toBe(at('15:30'));
    expect(nextServiceBoundary(odd, at('15:45'))).toBe(at('16:00'));
  });

  it('never counts a boundary that has passed on the phone clock: a boundary is only ever ahead', () => {
    expect(nextServiceBoundary(windowOf(), at('16:00'))).toBe(at('17:00'));
    expect(nextServiceBoundary(windowOf(), at('23:59'))).toBe(midnight());
  });

  it('has none for a service day that is over', () => {
    expect(nextServiceBoundary(windowOf(), Date.parse('2026-11-27T00:00:01+05:00'))).toBeNull();
  });

  it('reads the times at the resort (UTC+5), not the phone zone', () => {
    // 11:00 UTC is 16:00 at the resort.
    expect(nextServiceBoundary(windowOf(), Date.parse(`${DAY}T10:59:59Z`))).toBe(Date.parse(`${DAY}T11:00:00Z`));
  });

  it('skips a time the server did not send, and a day that is not a date', () => {
    expect(nextServiceBoundary(windowOf({ evening_opens_at: null, lock_time: null }), at('09:00'))).toBe(at('22:00'));
    expect(nextServiceBoundary(windowOf({ date: '' }), at('09:00'))).toBeNull();
    expect(nextServiceBoundary(windowOf({ evening_opens_at: '4 pm', lock_time: '17.00', service_day_end_time: '' }), at('09:00'))).toBe(midnight());
  });
});
