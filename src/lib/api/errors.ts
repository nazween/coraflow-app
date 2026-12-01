/**
 * The one error the API client throws. It is built from the server's error envelope (plan section 5.1), or by the
 * client itself for a failure that never reached the server ("network", "timeout", "aborted") or came back in a
 * shape the server does not use ("server_error").
 */

export interface ApiErrorInit {
  /** HTTP status; 0 when no answer arrived. */
  status: number;
  /** Snake_case code from the envelope, or one of the client's own: network, timeout, aborted, server_error. */
  code: string;
  /** A plain sentence that is safe to show to the person. */
  message: string;
  /** Field name to the list of messages, for a 422. */
  fields?: Record<string, string[]>;
  /** The optional detail code, for example `pin_locked` or `too_large`. */
  reason?: string | null;
  /** Seconds to wait before trying again, from the Retry-After header. */
  retryAfter?: number | null;
  /** Every other key the server put in the error object, for example `tries_left`. */
  extra?: Record<string, unknown>;
}

/** Codes of the 409 that sends the person to a forced screen (plan section 5.2). */
export const FORCED_CODES = ['first_login', 'new_pin'] as const;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string[]>;
  readonly reason: string | null;
  readonly retryAfter: number | null;
  readonly extra: Record<string, unknown>;

  constructor(init: ApiErrorInit) {
    super(init.message);
    // Keeps instanceof working when the class is compiled down to functions.
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.fields = init.fields ?? {};
    this.reason = init.reason ?? null;
    this.retryAfter = init.retryAfter ?? null;
    this.extra = init.extra ?? {};
  }

  /** 401: no valid token (unauthenticated, account_inactive, password_changed, token_idle). */
  isAuth(): boolean {
    return this.status === 401;
  }

  /** 409 first_login or new_pin: every call answers this until the person finishes the forced step. */
  isForced(): boolean {
    return this.status === 409 && (FORCED_CODES as readonly string[]).includes(this.code);
  }

  /** validation_failed: a 422 with field messages, or the 413 "too large" (reason `too_large`). */
  isValidation(): boolean {
    return this.code === 'validation_failed';
  }

  /**
   * The same request may succeed if it is sent again later: no connection, a timeout, 429, a busy or
   * restarting server (502, 503, 504) and a 409 idempotency_in_progress. A 500 is not, because it repeats.
   * The outbox and the query client use this; the client's own GET retry is narrower (see retry.ts).
   */
  isRetryable(): boolean {
    if (this.code === 'network' || this.code === 'timeout') return true;
    if (this.status === 429 || this.status === 502 || this.status === 503 || this.status === 504) return true;
    return this.status === 409 && this.code === 'idempotency_in_progress';
  }

  /** The first message for a field, or undefined. */
  fieldError(name: string): string | undefined {
    return this.fields[name]?.[0];
  }

  /** 403: signed in but not allowed. */
  isForbidden(): boolean {
    return this.status === 403;
  }

  isNotFound(): boolean {
    return this.status === 404;
  }

  /** 426: this app version is below the server's minimum. */
  isUpgradeRequired(): boolean {
    return this.status === 426;
  }

  /** 409 conflict or stale: the record changed or the action was already done. */
  isConflict(): boolean {
    return this.status === 409 && (this.code === 'conflict' || this.code === 'stale');
  }

  /** No answer arrived: the connection failed or the time limit ran out. */
  isNetwork(): boolean {
    return this.code === 'network' || this.code === 'timeout';
  }

  /** The caller cancelled the request. */
  isAborted(): boolean {
    return this.code === 'aborted';
  }
}

/** True for an ApiError, also one made by another copy of this module (separate module registries in tests). */
export function isApiError(value: unknown): value is ApiError {
  if (value instanceof ApiError) return true;
  const candidate = value as { name?: unknown; status?: unknown; code?: unknown } | null;
  return (
    value instanceof Error &&
    candidate?.name === 'ApiError' &&
    typeof candidate.status === 'number' &&
    typeof candidate.code === 'string'
  );
}
