import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import { AppState, type AppStateStatus } from 'react-native';

/** A query result counts as fresh for 30 seconds (plan 9.4). */
export const STALE_TIME_MS = 30_000;

/** Unused data stays in memory for 24 hours, as long as it may stay on disk (see persist.ts). */
export const GC_TIME_MS = 24 * 60 * 60 * 1000;

/**
 * How many times the query layer retries a failed read. Only failures the API client does not retry itself get
 * this extra try (see shouldRetryQuery): a timeout, a 502 or 504, or an error that did not come from the API client.
 */
export const MAX_QUERY_RETRIES = 1;

/**
 * The longest Retry-After (seconds) the query layer waits out. It matches the API client's own limit
 * (MAX_RETRY_AFTER_SECONDS in src/lib/api/retry.ts): a longer wish fails the query, so no screen spins for a minute.
 */
export const MAX_QUERY_RETRY_AFTER_SECONDS = 10;

/** Base wait before the first query-level retry, doubled for each later one, with jitter on top. */
const RETRY_BASE_DELAY_MS = 1_000;
/** Spread added to a Retry-After wait, so that many phones behind the resort's one public IP do not come back together. */
const RETRY_AFTER_JITTER_MS = 500;

/**
 * The slice of the API client's ApiError that this layer reads. The query layer does not import src/lib/api, so
 * an error is recognised by its shape: a numeric status and a string code.
 */
interface ApiErrorLike {
  status: number;
  code: string;
  retryAfter?: number | null;
  isRetryable?: () => boolean;
}

function isApiErrorLike(error: unknown): error is ApiErrorLike {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { status?: unknown; code?: unknown };
  return typeof candidate.status === 'number' && typeof candidate.code === 'string';
}

/** Plan 5.2: a lost connection, a timeout, 429 and a busy or restarting server (502, 503, 504) may pass later. */
function looksRetryable(error: ApiErrorLike): boolean {
  if (typeof error.isRetryable === 'function') return error.isRetryable();
  return (
    error.code === 'network' ||
    error.code === 'timeout' ||
    error.status === 429 ||
    error.status === 502 ||
    error.status === 503 ||
    error.status === 504
  );
}

/**
 * Failures the API client has already dealt with for a GET: it retries no-connection, 429 and 503 up to three
 * times with backoff, and throws them at once when the server asks for a longer wait than it accepts. Sending
 * the request again from here would start a second round against a portal that has just said "slow down".
 */
function handledByApiClient(error: ApiErrorLike): boolean {
  return error.code === 'network' || error.status === 429 || error.status === 503;
}

function retryAfterOf(error: unknown): number | null {
  if (!isApiErrorLike(error)) return null;
  const seconds = error.retryAfter;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/**
 * The `retry` option of every query. An ApiError that is not retryable (a 403, a 404, a validation error, an
 * expired session) fails at once, so a screen shows its forbidden or empty state without waiting. So do the
 * failures the API client already retried or refused to wait for (no connection, 429, 503), and any error whose
 * Retry-After is longer than MAX_QUERY_RETRY_AFTER_SECONDS. Every other failure is retried up to `maxRetries` times.
 */
export function shouldRetryQuery(failureCount: number, error: unknown, maxRetries = MAX_QUERY_RETRIES): boolean {
  if (isApiErrorLike(error)) {
    if (!looksRetryable(error) || handledByApiClient(error)) return false;
    const retryAfter = retryAfterOf(error);
    if (retryAfter !== null && retryAfter > MAX_QUERY_RETRY_AFTER_SECONDS) return false;
  }
  return failureCount < maxRetries;
}

/**
 * The `retryDelay` option of every query: milliseconds before retry number `failureCount` (0 for the first).
 * Never shorter than the server's Retry-After, plus up to half a second of jitter; without one, jittered
 * exponential backoff (0.5 to 1 s, then 1 to 2 s, ...).
 */
export function queryRetryDelay(failureCount: number, error: unknown, random: () => number = Math.random): number {
  const ceiling = RETRY_BASE_DELAY_MS * 2 ** Math.max(0, failureCount);
  const jittered = ceiling / 2 + random() * (ceiling / 2);
  const retryAfter = retryAfterOf(error);
  if (retryAfter === null) return jittered;
  return Math.max(jittered, retryAfter * 1000 + random() * RETRY_AFTER_JITTER_MS);
}

/**
 * Connects TanStack Query's two global managers to the phone: "focused" follows the app being in the foreground,
 * "online" follows NetInfo. Calling it again replaces the earlier listeners instead of adding more.
 */
export function wireQueryManagers(): void {
  focusManager.setEventListener((handleFocus) => {
    const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
      handleFocus(status === 'active');
    });
    return () => subscription?.remove();
  });

  onlineManager.setEventListener((setOnline) =>
    // isConnected is null while the state is still unknown, and isInternetReachable is often false behind the
    // resort's captive portal, so only a definite "not connected" counts as offline.
    NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false);
    }),
  );
}

/** The one QueryClient of the app (plan 9.4). Persistence is added by QueryProvider, not here. */
export function createQueryClient(): QueryClient {
  wireQueryManagers();
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_TIME_MS,
        gcTime: GC_TIME_MS,
        retry: (failureCount, error) => shouldRetryQuery(failureCount, error),
        retryDelay: (failureCount, error) => queryRetryDelay(failureCount, error),
        refetchOnReconnect: true,
      },
      // Writes go through the outbox, which owns retries and idempotency keys.
      mutations: { retry: false },
    },
  });
}
