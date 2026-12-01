/**
 * The request core and the verbs. Knows nothing about navigation, storage or React: the token and device id come
 * from getters set through configureApi(), and what the shell must react to leaves as events (events.ts).
 */
import {
  buildUserAgent,
  getApiConfig,
  getFetch,
  getRandom,
  getUploadFetch,
  resolveDeviceId,
  resolveToken,
} from './config';
import { mergeCallerHeaders } from './authHeaders';
import { ApiError } from './errors';
import { apiEvents, type ApiEventName } from './events';
import { newIdempotencyKey } from './idempotency';
import { interpretResponse, type Interpreted } from './parse';
import { serializeQuery } from './query';
import { MAX_GET_RETRIES, backoffDelayMs, shouldRetryGet } from './retry';
import type {
  ApiMeta,
  ApiResult,
  DeleteOptions,
  HttpMethod,
  QueryParams,
  RawRequestOptions,
  RequestOptions,
  UploadOptions,
} from './types';

/** Seconds of waiting before a request is abandoned with code "timeout". */
const DEFAULT_TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 60_000;

/** A scheme ("https:") or a protocol-relative start ("//"): not a path of the API. */
const NOT_A_PATH = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function buildUrl(baseUrl: string, path: string, query: QueryParams | undefined): string {
  // The bearer must only ever go to the configured API, so a full URL is refused instead of followed.
  if (NOT_A_PATH.test(path)) throw new TypeError('API paths are relative to the API base URL; a full URL was given.');
  const url = `${baseUrl}/${path.replace(/^\/+/, '')}`;
  const queryString = serializeQuery(query);
  if (queryString === '') return url;
  return `${url}${url.includes('?') ? '&' : '?'}${queryString}`;
}

function isFormData(value: unknown): value is FormData {
  return typeof FormData !== 'undefined' && value instanceof FormData;
}

const abortedError = () => new ApiError({ status: 0, code: 'aborted', message: 'The request was cancelled.' });

type Failure = Extract<Interpreted, { ok: false }>;

function transportFailure(code: 'network' | 'timeout' | 'aborted'): Failure {
  switch (code) {
    case 'timeout':
      return {
        ok: false,
        fromServer: false,
        error: new ApiError({ status: 0, code, message: 'This is taking too long. Check your connection and try again.' }),
      };
    case 'aborted':
      return { ok: false, fromServer: false, error: abortedError() };
    default:
      return {
        ok: false,
        fromServer: false,
        error: new ApiError({ status: 0, code, message: "Can't reach CoraFlow. Check your connection and try again." }),
      };
  }
}

/**
 * One request, bounded by the time limit and by the caller's signal. fetch is raced against both, so that a
 * fetch that ignores its abort signal cannot hang the call.
 */
async function attempt(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  multipart = false,
): Promise<Interpreted> {
  if (signal?.aborted) return transportFailure('aborted');

  const controller = new AbortController();
  let timedOut = false;
  let giveUp: () => void = () => undefined;
  const gaveUp = new Promise<never>((_resolve, reject) => {
    giveUp = () => reject(new Error('gave up'));
  });
  gaveUp.catch(() => undefined);

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
    giveUp();
  }, timeoutMs);
  const onCallerAbort = () => {
    controller.abort();
    giveUp();
  };
  signal?.addEventListener('abort', onCallerAbort);

  let answer: { status: number; retryAfter: string | null; text: string };
  try {
    const work = (async () => {
      // An upload goes through React Native's fetch: expo/fetch cannot send a `{uri, name, type}` file part (config.ts).
      const response = await (multipart ? getUploadFetch() : getFetch())(url, { ...init, signal: controller.signal });
      const text = await response.text();
      return { status: response.status, retryAfter: response.headers.get('Retry-After'), text };
    })();
    // If the limit wins the race, a late failure of the abandoned fetch is of no interest.
    work.catch(() => undefined);
    answer = await Promise.race([work, gaveUp]);
  } catch {
    if (timedOut) return transportFailure('timeout');
    if (signal?.aborted) return transportFailure('aborted');
    return transportFailure('network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
  return interpretResponse(answer.status, answer.retryAfter, answer.text);
}

/** Waits `ms`, or throws the "aborted" error as soon as the caller's signal fires. */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortedError());
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortedError());
    };
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function eventFor(error: ApiError): ApiEventName | null {
  if (error.status === 401) return 'auth:expired';
  if (error.status === 403) return 'auth:forbidden';
  if (error.isForced()) return 'auth:forced';
  if (error.status === 426) return 'app:upgrade';
  return null;
}

/**
 * Emits the event for a final error answer, once. The three auth events speak about "the current session", so they
 * are dropped when the session is no longer the one that sent the request: a 401 for the old user's token that
 * arrives after the next person signed in must not sign that person out.
 */
async function announce(error: ApiError, sentToken: string | null): Promise<void> {
  const event = eventFor(error);
  if (!event) return;
  if (event !== 'app:upgrade' && (await resolveToken()) !== sentToken) return;
  apiEvents.emit(event, {
    code: error.code,
    status: error.status,
    message: error.message,
    reason: error.reason,
    error,
  });
}

interface Internal {
  /** Real method for an upload that goes out as POST (PHP cannot read a multipart PATCH or PUT). */
  methodOverride?: 'PUT' | 'PATCH';
}

async function execute<T, M extends object>(
  method: HttpMethod,
  path: string,
  options: RawRequestOptions,
  internal: Internal = {},
): Promise<ApiResult<T, M>> {
  const config = getApiConfig();
  const verb = method.toUpperCase() as HttpMethod;
  const url = buildUrl(config.baseUrl, path, options.query);

  const token = options.token !== undefined ? options.token : await resolveToken();
  const deviceId = await resolveDeviceId();
  const isWrite = verb !== 'GET';

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': buildUserAgent(),
    'X-App-Version': config.appVersion,
  };
  if (deviceId) headers['X-Device-Id'] = deviceId;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (isWrite) headers['Idempotency-Key'] = options.idempotencyKey || newIdempotencyKey();
  if (internal.methodOverride) headers['X-HTTP-Method-Override'] = internal.methodOverride;

  let body: RequestInit['body'];
  let multipart = false;
  if (isWrite && options.body !== undefined && options.body !== null) {
    if (isFormData(options.body)) {
      // No Content-Type: fetch adds the multipart one with its boundary.
      body = options.body;
      multipart = true;
    } else {
      body = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }
  }

  // The caller's own headers go in last, under the reserved-name rule, into this request's fresh object only.
  mergeCallerHeaders(headers, options.headers, multipart);

  const requested = options.timeoutMs;
  const timeoutMs =
    typeof requested === 'number' && Number.isFinite(requested) && requested > 0
      ? requested
      : multipart
        ? UPLOAD_TIMEOUT_MS
        : DEFAULT_TIMEOUT_MS;

  const init: RequestInit = {
    method: internal.methodOverride ? 'POST' : verb,
    headers,
    body,
    // Web cookies of the portal must never ride along with an API call.
    credentials: 'omit',
  };

  const maxRetries = verb === 'GET' ? MAX_GET_RETRIES : 0;
  for (let retry = 0; ; retry += 1) {
    const outcome = await attempt(url, init, timeoutMs, options.signal, multipart);
    if (outcome.ok) return outcome.result as ApiResult<T, M>;

    const { error } = outcome;
    if (retry < maxRetries && shouldRetryGet(error)) {
      await pause(backoffDelayMs(retry, error.retryAfter, getRandom()), options.signal);
      continue;
    }
    if (outcome.fromServer && !options.silent) await announce(error, token ?? null);
    throw error;
  }
}

/** What a verb passes on: its own options, never a per-call token or the silent switch. */
function forVerb(options: RequestOptions, body?: unknown): RawRequestOptions {
  return { ...options, body, token: undefined, silent: undefined };
}

export const api = {
  /** GET. Retried up to 3 times on a network error, 429 and 503. */
  get<T, M extends object = ApiMeta>(path: string, options: RequestOptions = {}): Promise<ApiResult<T, M>> {
    return execute<T, M>('GET', path, forVerb(options));
  },

  post<T, M extends object = ApiMeta>(path: string, body?: unknown, options: RequestOptions = {}): Promise<ApiResult<T, M>> {
    return execute<T, M>('POST', path, forVerb(options, body));
  },

  put<T, M extends object = ApiMeta>(path: string, body?: unknown, options: RequestOptions = {}): Promise<ApiResult<T, M>> {
    return execute<T, M>('PUT', path, forVerb(options, body));
  },

  patch<T, M extends object = ApiMeta>(path: string, body?: unknown, options: RequestOptions = {}): Promise<ApiResult<T, M>> {
    return execute<T, M>('PATCH', path, forVerb(options, body));
  },

  delete<T, M extends object = ApiMeta>(path: string, options: DeleteOptions = {}): Promise<ApiResult<T, M>> {
    const { body, ...rest } = options;
    return execute<T, M>('DELETE', path, forVerb(rest, body));
  },

  /** Multipart upload. The FormData is sent as it is, with no Content-Type of ours. 60 s limit. */
  upload<T, M extends object = ApiMeta>(path: string, form: FormData, options: UploadOptions = {}): Promise<ApiResult<T, M>> {
    const { method = 'POST', ...rest } = options;
    if (method === 'POST') return execute<T, M>('POST', path, forVerb(rest, form));
    return execute<T, M>('POST', path, forVerb(rest, form), { methodOverride: method });
  },

  /**
   * The raw call, for the auth core. `token` sends that bearer instead of the configured one (null sends none),
   * and `silent: true` emits no event for any status, so a 401 on such a call never signs the current user out.
   */
  request<T, M extends object = ApiMeta>(method: HttpMethod, path: string, options: RawRequestOptions = {}): Promise<ApiResult<T, M>> {
    return execute<T, M>(method, path, options);
  },
};
