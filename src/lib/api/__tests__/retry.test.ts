import { ApiError } from '../errors';
import {
  MAX_GET_RETRIES,
  MAX_RETRY_AFTER_SECONDS,
  backoffDelayMs,
  parseRetryAfter,
  shouldRetryGet,
} from '../retry';

const err = (status: number, code: string, retryAfter: number | null = null) =>
  new ApiError({ status, code, message: 'x', retryAfter });

describe('parseRetryAfter', () => {
  it('reads seconds', () => {
    expect(parseRetryAfter('5')).toBe(5);
    expect(parseRetryAfter(' 0 ')).toBe(0);
  });

  it('reads an HTTP date relative to now and never goes below zero', () => {
    const now = Date.parse('2026-11-23T10:00:00Z');
    expect(parseRetryAfter('Mon, 23 Nov 2026 10:00:30 GMT', now)).toBe(30);
    expect(parseRetryAfter('Mon, 23 Nov 2026 09:00:00 GMT', now)).toBe(0);
  });

  it('gives null for a missing or unreadable value', () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('')).toBeNull();
    expect(parseRetryAfter('soon')).toBeNull();
    expect(parseRetryAfter('-3')).toBeNull();
  });
});

describe('shouldRetryGet', () => {
  it('retries network errors, 429 and 503 only', () => {
    expect(shouldRetryGet(err(0, 'network'))).toBe(true);
    expect(shouldRetryGet(err(429, 'rate_limited', 2))).toBe(true);
    expect(shouldRetryGet(err(503, 'busy', 5))).toBe(true);
    expect(shouldRetryGet(err(503, 'server_error'))).toBe(true);
    expect(shouldRetryGet(err(0, 'timeout'))).toBe(false);
    expect(shouldRetryGet(err(0, 'aborted'))).toBe(false);
    expect(shouldRetryGet(err(500, 'server_error'))).toBe(false);
    expect(shouldRetryGet(err(502, 'server_error'))).toBe(false);
    expect(shouldRetryGet(err(404, 'not_found'))).toBe(false);
    expect(shouldRetryGet(err(409, 'idempotency_in_progress'))).toBe(false);
  });

  it('gives up when the server asks for a wait longer than the cap', () => {
    expect(shouldRetryGet(err(429, 'rate_limited', MAX_RETRY_AFTER_SECONDS))).toBe(true);
    expect(shouldRetryGet(err(429, 'rate_limited', MAX_RETRY_AFTER_SECONDS + 1))).toBe(false);
  });
});

describe('backoffDelayMs', () => {
  it('grows with the retry number and stays inside the jitter band', () => {
    const lowest = [0, 1, 2].map((n) => backoffDelayMs(n, null, () => 0));
    const highest = [0, 1, 2].map((n) => backoffDelayMs(n, null, () => 0.999999));
    expect(lowest).toEqual([250, 500, 1000]);
    highest.forEach((value, index) => {
      expect(value).toBeGreaterThan(lowest[index]);
      expect(value).toBeLessThanOrEqual([500, 1000, 2000][index]);
    });
  });

  it('waits at least as long as Retry-After and adds a little jitter on top', () => {
    expect(backoffDelayMs(0, 2, () => 0)).toBe(2000);
    const jittered = backoffDelayMs(0, 2, () => 0.5);
    expect(jittered).toBeGreaterThan(2000);
    expect(jittered).toBeLessThanOrEqual(2500);
  });

  it('keeps the normal backoff when Retry-After is shorter', () => {
    expect(backoffDelayMs(2, 0, () => 0)).toBe(1000);
  });

  it('is exported with the plan numbers', () => {
    expect(MAX_GET_RETRIES).toBe(3);
  });
});
