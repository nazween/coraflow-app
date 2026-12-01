/**
 * The v1 envelope as the portal builds it (master plan section 5.1 and 5.2), for the fake server and for tests that
 * need a ready-made answer. Plain TypeScript: no Jest calls, no React.
 *
 *   ok(data, meta?)            200 {"data": ..., "meta": ...}
 *   created(data)              201
 *   noContent()                204, no body
 *   page(items, nextCursor)    200 with meta {next_cursor, has_more}
 *   paged(items, p)            200 with meta {page, per_page, total}
 *   apiError(code, message, status, extra?)   the failure envelope {"error": {code, message, fields?, reason?}}
 *   unauthenticated / forbidden / notFound / validationFailed / conflict / upgradeRequired / rateLimited / busy
 *
 * Every helper answers a `FakeReply`: the status, the body and the headers the server would send.
 */

const REPLY = Symbol.for('coraflow.testing.reply');

/** What a route answers. Build it with the helpers below rather than by hand. */
export interface FakeReply {
  readonly [REPLY]: true;
  status: number;
  /** The JSON body, or undefined for no body (204). */
  body?: unknown;
  headers: Record<string, string>;
}

export function isFakeReply(value: unknown): value is FakeReply {
  return typeof value === 'object' && value !== null && (value as { [REPLY]?: boolean })[REPLY] === true;
}

/** A reply from parts. Header names are kept as given; the server lower-cases them when it answers. */
export function reply(status: number, body?: unknown, headers: Record<string, string> = {}): FakeReply {
  return { [REPLY]: true, status, body, headers: { ...headers } };
}

export interface MetaMap {
  [key: string]: unknown;
}

/** 200 `{"data": ..., "meta": ...}`. `meta` is left out when it is empty, as the portal does. */
export function ok(data: unknown, meta: MetaMap = {}, status = 200): FakeReply {
  const body: Record<string, unknown> = { data };
  if (Object.keys(meta).length > 0) body.meta = meta;
  return reply(status, body);
}

/** 201 `{"data": ...}`. */
export function created(data: unknown, meta: MetaMap = {}): FakeReply {
  return ok(data, meta, 201);
}

/** 204, no body. */
export function noContent(): FakeReply {
  return reply(204);
}

/** A cursor-paged list (plan 5.4): `meta: {next_cursor, has_more}`. */
export function page(items: readonly unknown[], nextCursor: string | null = null): FakeReply {
  return ok([...items], { next_cursor: nextCursor, has_more: nextCursor !== null });
}

/** A page-numbered list for admin tables (plan 5.4): `meta: {page, per_page, total}`. */
export function paged(items: readonly unknown[], paging: { page?: number; per_page?: number; total?: number } = {}): FakeReply {
  return ok([...items], {
    page: paging.page ?? 1,
    per_page: paging.per_page ?? Math.max(items.length, 25),
    total: paging.total ?? items.length,
  });
}

export interface ErrorExtra {
  fields?: Record<string, string[]>;
  reason?: string;
  /** Response headers, such as `Retry-After`. */
  headers?: Record<string, string>;
  /** Any other key of the error object (for example `tries_left`). */
  [key: string]: unknown;
}

/** The failure envelope `{"error": {code, message, fields?, reason?}}`. */
export function apiError(code: string, message: string, status: number, extra: ErrorExtra = {}): FakeReply {
  const { headers, ...rest } = extra;
  return reply(status, { error: { code, message, ...rest } }, headers ?? {});
}

/** 401. `code` is one of `unauthenticated`, `account_inactive`, `password_changed`, `token_idle`. */
export function unauthenticated(code = 'unauthenticated', message = 'Please sign in again.'): FakeReply {
  return apiError(code, message, 401);
}

/** 403 `forbidden`. */
export function forbidden(message = "You don't have access to this.", reason?: string): FakeReply {
  return apiError('forbidden', message, 403, reason ? { reason } : {});
}

/** 404 `not_found`. */
export function notFound(message = "We couldn't find that."): FakeReply {
  return apiError('not_found', message, 404);
}

/** 422 `validation_failed` with field messages. */
export function validationFailed(fields: Record<string, string[]>, message = 'Please check the form.', reason?: string): FakeReply {
  return apiError('validation_failed', message, 422, reason ? { fields, reason } : { fields });
}

/** 409 `conflict` (or `stale`); `reason` says why. */
export function conflict(reason: string, message = 'That changed in the meantime.', code: 'conflict' | 'stale' = 'conflict'): FakeReply {
  return apiError(code, message, 409, { reason });
}

/** 426 `upgrade_required`. */
export function upgradeRequired(message = 'Please update the app to keep using it.'): FakeReply {
  return apiError('upgrade_required', message, 426);
}

/** 429 `rate_limited` with `Retry-After`. */
export function rateLimited(retryAfterSeconds = 30, message = 'Too many requests. Please wait a moment and try again.'): FakeReply {
  return apiError('rate_limited', message, 429, { headers: { 'Retry-After': String(retryAfterSeconds) } });
}

/** 503 `busy` with `Retry-After: 5`. */
export function busy(message = 'The system is busy. Please try again in a moment.'): FakeReply {
  return apiError('busy', message, 503, { headers: { 'Retry-After': '5' } });
}
