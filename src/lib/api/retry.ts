/**
 * Retry rules for GET requests (plan sections 5.2 and 9.2). Writes are never retried here: the outbox does that,
 * with the same Idempotency-Key.
 */
import type { ApiError } from './errors';

/** A GET is tried again at most this many times after the first request (so up to 4 requests). */
export const MAX_GET_RETRIES = 3;

/**
 * The longest Retry-After the client will wait out by itself. A longer wish (a 60 s rate limit) is thrown to the
 * caller with `retryAfter` set, so that a screen never hangs on a spinner for a minute.
 */
export const MAX_RETRY_AFTER_SECONDS = 10;

const BASE_DELAY_MS = 500;
const RETRY_AFTER_JITTER_MS = 500;

/** Reads a Retry-After header: whole seconds, or an HTTP date. Returns seconds, or null if it is missing or unreadable. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (text === '') return null;
  if (/^\d+$/.test(text)) return Number(text);
  // An HTTP date always has letters in it; this keeps a stray "-3" from being read as a year.
  if (!/[a-z]/i.test(text)) return null;
  const at = Date.parse(text);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

/**
 * Whether the client retries this failed GET by itself: no connection (code "network"), 429 and 503, and only
 * when the server does not ask for more than MAX_RETRY_AFTER_SECONDS. A timeout is not retried: waiting out
 * another 20 s, up to three times, would leave a screen loading for over a minute. (`ApiError.isRetryable()` is
 * wider and is meant for the outbox and the query client, which decide for themselves.)
 */
export function shouldRetryGet(error: ApiError): boolean {
  const retryable = error.code === 'network' || error.status === 429 || error.status === 503;
  if (!retryable) return false;
  return error.retryAfter === null || error.retryAfter <= MAX_RETRY_AFTER_SECONDS;
}

/**
 * Milliseconds to wait before retry number `retryIndex` (0 for the first retry). Without Retry-After this is
 * jittered exponential backoff, 250 to 500 ms, then 500 to 1000 ms, then 1 to 2 s. With Retry-After the wait is
 * never shorter than the server asked, plus up to half a second of jitter so that many phones behind one public
 * IP do not come back in the same instant.
 */
export function backoffDelayMs(retryIndex: number, retryAfter: number | null, random: () => number): number {
  const ceiling = BASE_DELAY_MS * 2 ** retryIndex;
  const jittered = ceiling / 2 + random() * (ceiling / 2);
  if (retryAfter === null) return jittered;
  return Math.max(jittered, retryAfter * 1000 + random() * RETRY_AFTER_JITTER_MS);
}
