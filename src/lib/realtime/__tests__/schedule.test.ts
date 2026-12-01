import {
  AUTH_RETRY_MIN_MS,
  authFailureDelayMs,
  normalisePollSeconds,
  pollDelayMs,
  reconnectDelayMs,
} from '../schedule';

describe('normalisePollSeconds', () => {
  it('defaults to 30 and keeps the value between 5 and 600', () => {
    expect(normalisePollSeconds(45)).toBe(45);
    expect(normalisePollSeconds(undefined)).toBe(30);
    expect(normalisePollSeconds(0)).toBe(30);
    expect(normalisePollSeconds(-1)).toBe(30);
    expect(normalisePollSeconds('abc')).toBe(30);
    expect(normalisePollSeconds('60')).toBe(60);
    expect(normalisePollSeconds(1)).toBe(5);
    expect(normalisePollSeconds(100000)).toBe(600);
  });
});

describe('pollDelayMs', () => {
  it('varies by 20 % either way', () => {
    expect(pollDelayMs(30, () => 0)).toBe(24000);
    expect(pollDelayMs(30, () => 0.5)).toBe(30000);
    expect(pollDelayMs(30, () => 0.999999)).toBeGreaterThanOrEqual(35999);
    expect(pollDelayMs(30, () => 0.999999)).toBeLessThanOrEqual(36000);
  });

  it('stays inside the band for any random value', () => {
    for (let i = 0; i < 200; i += 1) {
      const ms = pollDelayMs(30, Math.random);
      expect(ms).toBeGreaterThanOrEqual(24000);
      expect(ms).toBeLessThanOrEqual(36000);
    }
  });
});

describe('reconnectDelayMs', () => {
  it('doubles with each failure, between 1 s and 60 s', () => {
    const low = (attempt: number) => reconnectDelayMs(attempt, () => 0);
    const high = (attempt: number) => reconnectDelayMs(attempt, () => 0.999999);
    expect([0, 1, 2, 3, 4, 5].map(low)).toEqual([1000, 2000, 4000, 8000, 16000, 30000]);
    expect([0, 1, 2, 3, 4, 5].map(high)).toEqual([2000, 4000, 8000, 16000, 32000, 60000]);
  });

  it('stays at 30-60 s for any later attempt and never leaves 1-60 s', () => {
    for (const attempt of [6, 7, 20, 1000]) {
      expect(reconnectDelayMs(attempt, () => 0)).toBe(30000);
      expect(reconnectDelayMs(attempt, () => 0.999999)).toBe(60000);
    }
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const ms = reconnectDelayMs(attempt, Math.random);
      expect(ms).toBeGreaterThanOrEqual(1000);
      expect(ms).toBeLessThanOrEqual(60000);
    }
  });

  it('treats a bad attempt count or random value safely', () => {
    expect(reconnectDelayMs(-3, () => 0)).toBe(1000);
    expect(reconnectDelayMs(0, () => Number.NaN)).toBeGreaterThanOrEqual(1000);
  });
});

describe('authFailureDelayMs', () => {
  it('is never under 30 s and never over 60 s', () => {
    expect(AUTH_RETRY_MIN_MS).toBe(30000);
    for (const attempt of [0, 1, 2, 3, 4, 5, 9]) {
      for (const r of [0, 0.3, 0.999999]) {
        const ms = authFailureDelayMs(attempt, () => r);
        expect(ms).toBeGreaterThanOrEqual(30000);
        expect(ms).toBeLessThanOrEqual(60000);
      }
    }
    expect(authFailureDelayMs(0, () => 0)).toBe(30000);
  });
});
