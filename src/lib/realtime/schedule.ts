/**
 * Pure timing helpers of the manager. Every one takes `random` (like Math.random) so that tests can fix it.
 */

export const DEFAULT_POLL_SECONDS = 30;
const MIN_POLL_SECONDS = 5;
const MAX_POLL_SECONDS = 600;
/** The pulse interval varies by this fraction either way so that phones do not poll in step. */
export const POLL_JITTER = 0.2;

export const RECONNECT_MIN_MS = 1000;
export const RECONNECT_MAX_MS = 60000;
/** A failed channel authorisation is not retried sooner than this. */
export const AUTH_RETRY_MIN_MS = 30000;
const AUTH_RETRY_JITTER_MS = 10000;

/** A random value forced into 0-1; a broken source gives 0.5. */
export function unit(random: () => number): number {
  const value = random();
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0.5;
}

/** A poll interval from the server or the settings: seconds, 30 when unusable, kept between 5 and 600. */
export function normalisePollSeconds(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return DEFAULT_POLL_SECONDS;
  return Math.min(MAX_POLL_SECONDS, Math.max(MIN_POLL_SECONDS, n));
}

/** Milliseconds until the next pulse: the interval plus or minus 20 %. */
export function pollDelayMs(pollSeconds: number, random: () => number): number {
  const base = normalisePollSeconds(pollSeconds) * 1000;
  return Math.round(base * (1 - POLL_JITTER + 2 * POLL_JITTER * unit(random)));
}

/**
 * Reconnect delay after the `attempt`-th failure in a row (0 for the first): exponential with jitter, always
 * between 1 s and 60 s. The ranges are 1-2 s, 2-4 s, 4-8 s, 8-16 s, 16-32 s and then 30-60 s, so phones that
 * lost the relay together do not come back together.
 */
export function reconnectDelayMs(attempt: number, random: () => number): number {
  const exponent = Math.min(Math.max(Math.floor(attempt), 0), 10) + 1;
  const high = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** exponent);
  const low = Math.max(RECONNECT_MIN_MS, high / 2);
  return Math.round(low + unit(random) * (high - low));
}

/**
 * Delay after a failed channel authorisation: never under 30 s (a broken auth endpoint must not be hammered by
 * every phone in the resort), with a little jitter, and never under the ordinary reconnect delay.
 */
export function authFailureDelayMs(attempt: number, random: () => number): number {
  const floor = AUTH_RETRY_MIN_MS + Math.round(unit(random) * AUTH_RETRY_JITTER_MS);
  return Math.min(RECONNECT_MAX_MS, Math.max(floor, reconnectDelayMs(attempt, random)));
}
