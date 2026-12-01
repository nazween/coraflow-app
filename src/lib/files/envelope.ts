/**
 * Turns a failed download into a FileError. A non-2xx answer is read as the server's error envelope (plan section
 * 5.1: `{"error": {"code", "message", "fields"?, "reason"?}}`); an answer that is not the envelope gets the code
 * and sentence plan section 5.2 gives to its status. Pure: it only looks at the status, the headers and the text.
 */
import { FileError } from './types';

type Json = Record<string, unknown>;

/** An error body larger than this is a web page, not an envelope: it is not read. */
export const MAX_ERROR_BODY_BYTES = 64 * 1024;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function codeForStatus(status: number): string {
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

function messageForStatus(status: number): string {
  switch (status) {
    case 401:
      return 'Please sign in again.';
    case 403:
      return "You don't have access to this file.";
    case 404:
      return "We couldn't find that file.";
    case 413:
      return 'That file is too large.';
    case 426:
      return 'Update the app to download this.';
    case 429:
      return 'Too many requests. Wait a moment and try again.';
    case 503:
      return 'The portal is busy. Try again in a moment.';
    default:
      return 'The download failed. Try again.';
  }
}

function header(headers: Record<string, string>, name: string): string | null {
  const wanted = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) return headers[key];
  }
  return null;
}

/** Retry-After as whole seconds; a date or nonsense gives null. */
function retryAfter(headers: Record<string, string>): number | null {
  const value = header(headers, 'retry-after');
  if (value === null || !/^\d{1,6}$/.test(value.trim())) return null;
  return Number(value.trim());
}

function fieldsFrom(value: unknown): Record<string, string[]> {
  if (!isObject(value)) return {};
  const fields: Record<string, string[]> = {};
  for (const [name, messages] of Object.entries(value)) {
    if (Array.isArray(messages)) fields[name] = messages.filter((m): m is string => typeof m === 'string');
  }
  return fields;
}

/**
 * `body` is the text the server sent with the failed answer (null when it was too large or unreadable).
 * The envelope's code, message, fields and reason are used as sent; any other key lands in `extra`.
 */
export function errorFromAnswer(status: number, body: string | null, headers: Record<string, string> = {}): FileError {
  let parsed: unknown = null;
  if (body !== null) {
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = null;
    }
  }
  const envelope = isObject(parsed) && isObject(parsed.error) ? parsed.error : null;
  const code = text(envelope?.code) ?? codeForStatus(status);
  const message = text(envelope?.message) ?? (isObject(parsed) ? text(parsed.message) : null) ?? messageForStatus(status);

  const extra: Record<string, unknown> = {};
  if (envelope) {
    for (const [key, value] of Object.entries(envelope)) {
      if (!['code', 'message', 'fields', 'reason'].includes(key)) extra[key] = value;
    }
  }
  return new FileError({
    status,
    code,
    message,
    fields: fieldsFrom(envelope?.fields),
    reason: text(envelope?.reason),
    retryAfter: retryAfter(headers),
    extra,
  });
}

/** No answer arrived: the connection failed, or the caller cancelled. */
export function errorFromTransport(cause: unknown, signal?: AbortSignal): FileError {
  if (signal?.aborted || (cause instanceof FileError && cause.code === 'aborted')) {
    return new FileError({ status: 0, code: 'aborted', message: 'The download was cancelled.' });
  }
  if (cause instanceof FileError) return cause;
  return new FileError({
    status: 0,
    code: 'network',
    message: 'No connection. Check your network and try again.',
  });
}
