/** Waits between tries of one entry: 2 s, 5 s, 15 s, 60 s, then every 5 minutes (plan section 9.5). */
export const BACKOFF_STEPS_MS: readonly number[] = [2_000, 5_000, 15_000, 60_000];
export const BACKOFF_CAP_MS = 300_000;

/** A `Retry-After` longer than this is cut, so a broken header cannot park the queue for days. */
export const MAX_RETRY_AFTER_MS = 3_600_000;

/** Wait after the `failedAttempts`-th failed try (1 = the first failure). */
export function backoffDelayMs(failedAttempts: number): number {
  const index = Math.max(1, Math.floor(failedAttempts)) - 1;
  return index < BACKOFF_STEPS_MS.length ? BACKOFF_STEPS_MS[index] : BACKOFF_CAP_MS;
}

/** The server's `Retry-After` (seconds) in milliseconds, or 0 when it is missing or not a usable number. */
export function retryAfterMs(retryAfterSeconds: number | null | undefined): number {
  if (typeof retryAfterSeconds !== 'number' || !Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) return 0;
  return Math.min(retryAfterSeconds * 1000, MAX_RETRY_AFTER_MS);
}

/** The wait before the next try: the backoff step, or the server's `Retry-After` when that is longer. */
export function retryDelayMs(failedAttempts: number, retryAfterSeconds?: number | null): number {
  return Math.max(backoffDelayMs(failedAttempts), retryAfterMs(retryAfterSeconds));
}
