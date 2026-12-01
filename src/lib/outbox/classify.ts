import type { OutboxError, SendResult } from './types';

/**
 * What the outbox does with an answer.
 * - `done`: the server accepted the write.
 * - `dead`: refused for good; the module is told and the entry is never sent again.
 * - `pause`: the person's queue stops until `resume(userId)` (signed out, or a forced screen is in the way).
 * - `retry`: try again later with the same Idempotency-Key.
 */
export type Outcome =
  | { type: 'done'; data: unknown }
  | { type: 'dead'; error: OutboxError }
  | { type: 'pause'; error: OutboxError }
  | { type: 'retry'; error: OutboxError; retryAfter?: number };

/**
 * A 500 (or an answer the app does not understand) is retried a few times and then given up, so one write that
 * the server cannot handle never blocks the queue forever. Gateway answers and the transient statuses below are
 * retried without limit, as is a missing answer: the phone may simply be out of range.
 */
export const MAX_UNEXPECTED_ATTEMPTS = 5;

/** Proxy and Cloudflare answers that mean "the portal could not answer now". */
function isGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
}

function errorOf(result: SendResult, status: number): OutboxError {
  const error: OutboxError = { ...(result.error ?? {}), status };
  if (status === 0 && !error.code) error.code = 'network_error';
  return error;
}

/**
 * Maps an answer to an outcome. `attempts` is the number of tries made so far, including the one that just ended.
 * The rules follow master plan sections 5.2, 5.5 and 9.5.
 */
export function classifyResult(result: SendResult, attempts: number): Outcome {
  const status = typeof result.status === 'number' && Number.isInteger(result.status) ? result.status : 0;
  const error = errorOf(result, status);
  const code = error.code;

  if (status >= 200 && status < 300) return { type: 'done', data: result.data };

  // The token is no longer accepted: keep the entry and wait for the same person to sign in again.
  if (status === 401) return { type: 'pause', error };

  if (status === 409) {
    if (code === 'idempotency_in_progress') return { type: 'retry', error, retryAfter: result.retryAfter };
    // The forced first-login or new-PIN screen has to be finished first; the write itself is fine.
    if (code === 'first_login' || code === 'new_pin') return { type: 'pause', error };
    return { type: 'dead', error }; // conflict, stale, already handled, ...
  }

  // The app is too old for the server. Nothing can be sent until it is updated; do not lose the entries.
  if (status === 426) return { type: 'pause', error };

  if (status === 408 || status === 429) return { type: 'retry', error, retryAfter: result.retryAfter };

  // 400, 403, 404, 405, 413, 422 and every other client error: sending the same thing again cannot help.
  if (status >= 400 && status < 500) return { type: 'dead', error };

  if (status === 0 || isGatewayStatus(status)) return { type: 'retry', error, retryAfter: result.retryAfter };

  // 500 and the rest (1xx, 3xx, odd 5xx).
  if (attempts >= MAX_UNEXPECTED_ATTEMPTS) {
    return { type: 'dead', error: { ...error, code: error.code ?? 'server_error' } };
  }
  return { type: 'retry', error, retryAfter: result.retryAfter };
}

/** A short text for `last_error`: status and code only, never the body or the message of a person. */
export function describeFailure(error: OutboxError): string {
  const parts: string[] = [];
  if (error.status === 0) parts.push('no answer');
  else if (typeof error.status === 'number') parts.push(String(error.status));
  if (error.code) parts.push(error.code);
  if (error.reason) parts.push(error.reason);
  return parts.join(' ') || 'failed';
}
