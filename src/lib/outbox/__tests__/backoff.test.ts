import {
  BACKOFF_CAP_MS,
  MAX_RETRY_AFTER_MS,
  backoffDelayMs,
  retryAfterMs,
  retryDelayMs,
} from '../backoff';

describe('backoffDelayMs', () => {
  it('waits 2 s, 5 s, 15 s and 60 s after the first four failures', () => {
    expect([1, 2, 3, 4].map(backoffDelayMs)).toEqual([2_000, 5_000, 15_000, 60_000]);
  });

  it('then waits 5 minutes every time', () => {
    expect([5, 6, 7, 50].map(backoffDelayMs)).toEqual([300_000, 300_000, 300_000, 300_000]);
    expect(BACKOFF_CAP_MS).toBe(300_000);
  });

  it('treats a count below one as the first failure', () => {
    expect(backoffDelayMs(0)).toBe(2_000);
    expect(backoffDelayMs(-3)).toBe(2_000);
  });
});

describe('retryAfterMs', () => {
  it('converts seconds to milliseconds', () => {
    expect(retryAfterMs(2)).toBe(2_000);
    expect(retryAfterMs(90)).toBe(90_000);
  });

  it('ignores a missing, zero, negative or broken value', () => {
    for (const value of [undefined, null, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(retryAfterMs(value)).toBe(0);
    }
  });

  it('cuts an absurd value to one hour', () => {
    expect(retryAfterMs(10 * 365 * 24 * 3600)).toBe(MAX_RETRY_AFTER_MS);
  });
});

describe('retryDelayMs', () => {
  it('uses the backoff step when there is no Retry-After', () => {
    expect(retryDelayMs(1)).toBe(2_000);
    expect(retryDelayMs(3, null)).toBe(15_000);
  });

  it('lets Retry-After win when it is longer', () => {
    expect(retryDelayMs(1, 30)).toBe(30_000);
    expect(retryDelayMs(5, 600)).toBe(600_000);
  });

  it('keeps the backoff step when Retry-After is shorter', () => {
    expect(retryDelayMs(4, 5)).toBe(60_000);
    expect(retryDelayMs(1, 2)).toBe(2_000);
  });
});
