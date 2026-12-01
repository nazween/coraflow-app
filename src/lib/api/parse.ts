/**
 * Turns one HTTP answer into either a result ({data, meta}) or an ApiError. Pure: it only looks at the status,
 * the Retry-After header and the body text.
 */
import { ApiError } from './errors';
import { parseRetryAfter } from './retry';
import type { ApiMeta, ApiResult } from './types';

type Json = Record<string, unknown>;

export type Interpreted =
  | { ok: true; result: ApiResult<unknown> }
  /**
   * `fromServer` is true when the body was JSON, so the answer really came from the portal. An HTML page from a
   * proxy or a captive portal is not: the client reports it as an error but emits no auth event for it.
   */
  | { ok: false; error: ApiError; fromServer: boolean };

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The code the plan gives to a status (section 5.2), for a JSON answer that is not in the envelope. */
export function codeForStatus(status: number): string {
  switch (status) {
    case 400:
    case 405:
      return 'bad_request';
    case 401:
      return 'unauthenticated';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 413:
    case 422:
      return 'validation_failed';
    case 426:
      return 'upgrade_required';
    case 429:
      return 'rate_limited';
    case 503:
      return 'busy';
    default:
      return 'server_error';
  }
}

/** A plain sentence for when the server sent none. */
export function messageForStatus(status: number): string {
  switch (status) {
    case 401:
      return 'Please sign in again.';
    case 403:
      return "You don't have access to this.";
    case 404:
      return "We couldn't find that.";
    case 413:
      return 'That file is too large.';
    case 426:
      return 'Please update the app to keep using it.';
    case 429:
      return 'Too many requests. Please wait a moment and try again.';
    case 503:
      return 'The system is busy. Please try again in a moment.';
    default:
      return status >= 500 ? 'Something went wrong. Please try again.' : 'That request could not be understood.';
  }
}

const NOT_AN_ANSWER = 'Something went wrong. Please try again.';

function normaliseFields(value: unknown): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  if (!isObject(value)) return fields;
  for (const [name, messages] of Object.entries(value)) {
    if (typeof messages === 'string') fields[name] = [messages];
    else if (Array.isArray(messages)) {
      const texts = messages.filter((m): m is string => typeof m === 'string');
      if (texts.length > 0) fields[name] = texts;
    }
  }
  return fields;
}

export function interpretResponse(status: number, retryAfterHeader: string | null, text: string): Interpreted {
  const trimmed = text.trim();
  let json: unknown;
  let isJson = false;
  if (trimmed !== '') {
    try {
      json = JSON.parse(trimmed);
      isJson = true;
    } catch {
      isJson = false;
    }
  }

  if (status >= 200 && status < 300) {
    if (status === 204 || trimmed === '') return { ok: true, result: { data: null, meta: {} } };
    if (!isJson) {
      return {
        ok: false,
        fromServer: false,
        error: new ApiError({ status, code: 'server_error', message: NOT_AN_ANSWER, reason: 'not_json' }),
      };
    }
    // The envelope has a "data" key. Anything else that is JSON (the socket channel auth answers {"auth": ...})
    // is handed over as it is.
    if (isObject(json) && 'data' in json) {
      const meta = isObject(json.meta) ? (json.meta as ApiMeta) : {};
      return { ok: true, result: { data: json.data ?? null, meta } };
    }
    return { ok: true, result: { data: json, meta: {} } };
  }

  const retryAfter = parseRetryAfter(retryAfterHeader);

  if (isJson && isObject(json) && isObject(json.error) && typeof json.error.code === 'string') {
    const { code, message, fields, reason, ...extra } = json.error;
    return {
      ok: false,
      fromServer: true,
      error: new ApiError({
        status,
        code: code as string,
        message: typeof message === 'string' && message !== '' ? message : messageForStatus(status),
        fields: normaliseFields(fields),
        reason: typeof reason === 'string' && reason !== '' ? reason : null,
        retryAfter,
        extra,
      }),
    };
  }

  if (isJson && isObject(json)) {
    return {
      ok: false,
      fromServer: true,
      error: new ApiError({
        status,
        code: codeForStatus(status),
        message: typeof json.message === 'string' && json.message !== '' ? json.message : messageForStatus(status),
        retryAfter,
      }),
    };
  }

  return {
    ok: false,
    fromServer: false,
    error: new ApiError({
      status,
      code: 'server_error',
      message: status >= 500 ? NOT_AN_ANSWER : messageForStatus(status),
      reason: 'not_json',
      retryAfter,
    }),
  };
}
