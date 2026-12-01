/**
 * Types of the API client. The server envelope is described in plan section 5.1:
 *   success  {"data": ..., "meta": {...}}   (meta may be missing)
 *   failure  {"error": {"code", "message", "fields"?, "reason"?, ...}}
 */

/** Cursor paging: `?cursor=&limit=`. */
export interface CursorMeta {
  next_cursor: string | null;
  has_more: boolean;
}

/** Page-number paging for admin tables: `?page=&per_page=`. */
export interface PageNumberMeta {
  page: number;
  per_page: number;
  total: number;
}

export type PageMeta = CursorMeta | PageNumberMeta;

/**
 * The default type of `meta`: any object, with the paging keys typed when they are present. A call that knows
 * its paging style asks for it, for example `api.get<Item[], CursorMeta>('/feed')`.
 */
export type ApiMeta = Record<string, unknown> & Partial<CursorMeta> & Partial<PageNumberMeta>;

/** What every verb resolves to. `meta` is `{}` when the server sent none; `data` is `null` for 204. */
export interface ApiResult<T, M extends object = ApiMeta> {
  data: T;
  meta: M;
}

/** The error object inside the failure envelope. Keys the app does not know are kept and end up in `ApiError.extra`. */
export interface ApiErrorObject {
  code: string;
  message: string;
  fields?: Record<string, string[]>;
  reason?: string;
  [key: string]: unknown;
}

export interface ApiErrorBody {
  error: ApiErrorObject;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A value of a query object. Arrays are written as `key[]=v`, nested objects as `key[sub]=v`. */
export type QueryValue = string | number | boolean | null | undefined | QueryValue[] | { [key: string]: QueryValue };
export type QueryParams = Record<string, QueryValue>;

/** Options that every verb takes. */
export interface RequestOptions {
  /** Query string values; undefined and null are left out. */
  query?: QueryParams;
  /** Cancels the request. The call then fails with code "aborted". */
  signal?: AbortSignal;
  /** Writes only. The key to send as Idempotency-Key; a new uuid v4 is made when it is not given. */
  idempotencyKey?: string;
  /** Replaces the default time limit (20 s, 60 s for uploads). */
  timeoutMs?: number;
  /**
   * Extra headers for this one request, for example `{ 'X-GuestId-Device': secret }`. Authorization, Idempotency-Key,
   * Accept, User-Agent, X-App-Version and X-Device-Id (in any letter case) are the client's own and are dropped
   * (Content-Type too, on an upload); in development one warning names the dropped header.
   */
  headers?: Record<string, string>;
}

/** Options of `api.request`, the escape hatch the auth core uses. */
export interface RawRequestOptions extends RequestOptions {
  /** A JSON-able value, or a FormData (sent as multipart without a Content-Type). */
  body?: unknown;
  /**
   * The bearer to send instead of the configured one. `null` sends no Authorization header at all. The
   * configured token getter is not read when this is given.
   */
  token?: string | null;
  /** Emit no event for any status. A 401 on a silent call never signs the current user out. */
  silent?: boolean;
}

/** `api.delete` may carry a body (for example a device token). */
export interface DeleteOptions extends RequestOptions {
  body?: unknown;
}

export interface UploadOptions extends RequestOptions {
  /**
   * The HTTP method of the upload, POST by default. PHP does not read a multipart PATCH or PUT, so those two are
   * sent as POST with `X-HTTP-Method-Override`, which Laravel turns back into the real method.
   */
  method?: 'POST' | 'PUT' | 'PATCH';
}

/** The part of a fetch answer the client reads, so that any fetch, real or fake, fits. */
export interface FetchResponseLike {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<FetchResponseLike>;

export type Platform = 'ios' | 'android';

/** A value that may arrive later, for getters that read storage. */
export type MaybePromise<T> = T | Promise<T>;

export interface ApiConfig {
  /** For example https://portal.coracoraresorts.com/api/v1 */
  baseUrl: string;
  /** The current bearer, or null when signed out. Called for every request. */
  getToken: () => MaybePromise<string | null>;
  /** The device id label sent as X-Device-Id, or null when there is none yet. */
  getDeviceId: () => MaybePromise<string | null>;
  appVersion: string;
  buildNumber: string;
  platform: Platform;
  /** Defaults to the global fetch, looked up at request time. Tests inject a fake. */
  fetch: FetchLike;
  /** Source of jitter, 0 up to (not including) 1. Tests inject a fixed value. */
  random: () => number;
}
