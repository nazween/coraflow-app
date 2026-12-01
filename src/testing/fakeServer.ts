/**
 * An in-memory stand-in for the portal's `/api/v1`, for tests of screens and of whole flows. It is a `fetch` that plugs
 * into the app's API client (`configureApi({ fetch: server.fetch })`; `renderWithApp` does it for you). Nothing leaves
 * the machine and nothing here calls Jest, so it also works in plain Node scripts.
 *
 * It keeps to master plan section 5 where a test can notice:
 *
 *  - the envelope and the status and error codes of 5.1 and 5.2 (see `envelope.ts`); an unknown URL answers 404
 *    `not_found`, a wrong method 405 `bad_request` with reason `method_not_allowed`;
 *  - bearer tokens (5.8): a token is issued at sign-in, one per device id; the server can revoke tokens, which answer
 *    401 `unauthenticated` / `account_inactive` / `password_changed` / `token_idle` once and are then gone;
 *  - the forced flows (5.7): while a person must still choose a password or PIN, every route outside the allow-list
 *    answers 409 `first_login` / `new_pin`;
 *  - the version gate: an `X-App-Version` below the settings' minimum answers 426 `upgrade_required`;
 *  - idempotency (5.5): the same `Idempotency-Key` with the same request replays the first answer with
 *    `Idempotent-Replay: true` and does not run the route again; a different request under that key answers 422
 *    `idempotency_key_reused`; a key still running answers 409 `idempotency_in_progress` + `Retry-After: 2`; only final
 *    answers are kept (2xx, 400, 403, 404, 409 conflict/stale, 422); answers that carry a secret are kept as a status only
 *    and replay as `{"data": null, "meta": {"replayed": true, "refetch": true}}`.
 *
 * A module test registers the routes its screen calls (`server.get('/exit-passes', page([...]))`), then reads
 * `server.log` or `server.requests('POST /exit-passes')` to see what the app sent. The sign-in, `/me`, `/settings/app`,
 * logout, device, pulse and channel-auth routes exist already, with the six fixture people of `fixtures.ts`.
 */
import type { ForcedState, Me } from '@/lib/auth';
import type { FetchLike, FetchResponseLike } from '@/lib/api';

import {
  apiError,
  isFakeReply,
  noContent,
  ok,
  reply,
  type FakeReply,
} from './envelope';
import { FIXTURE_PASSWORD, ROLE_NAMES, loginPayloadFor, meFixture, type RoleName } from './fixtures';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** The default API base. The server finds the path after `/api/v1` in any URL, so another base works too. */
export const FAKE_BASE_URL = 'https://portal.coracoraresorts.com/api/v1';

// ---------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------

/** What a route handler sees. */
export interface FakeRequest {
  method: Method;
  /** The path below the API base, with a leading slash and no query: `/exit-passes/12`. */
  path: string;
  url: string;
  /** Query values by name. `ids[]=1&ids[]=2` arrives as `ids: ['1', '2']`; `filter[a]=1` keeps the name `filter[a]`. */
  query: Record<string, string | string[]>;
  /** The `:name` parts of the route pattern. */
  params: Record<string, string>;
  /** Header names are lower-cased. */
  headers: Record<string, string>;
  /** The parsed JSON body, or the text fields of a multipart form, or null. */
  body: unknown;
  /** The multipart form, when the request was one. */
  form: FormData | null;
  /** The bearer the request carried, or null. */
  bearer: string | null;
  /** The token behind the bearer, when it is valid. */
  token: FakeToken | null;
  user: FakeUser | null;
  idempotencyKey: string | null;
}

/** What a route may answer: a reply from `envelope.ts`, or any data (answered as `ok(data)`), or nothing (204). */
export type HandlerResult = FakeReply | NonNullable<unknown> | null | undefined;
export type Handler = (request: FakeRequest, server: FakeServer) => HandlerResult | Promise<HandlerResult>;
/**
 * A handler, a ready reply, or plain data. (Written as a union with `NonNullable<unknown>` rather than `unknown`, so that
 * an arrow function passed as the response still gets the `Handler` parameter types.)
 */
export type RouteResponse = Handler | FakeReply | NonNullable<unknown> | null | undefined;

export interface RouteOptions {
  /** `false`: no bearer is needed and the forced-flow and idempotency rules do not apply. Default `true`. */
  auth?: boolean;
  /** `'required'`: 400 when `Idempotency-Key` is missing. `'nostore'`: the answer is never kept. `false`: no replay at all. */
  idempotency?: 'required' | 'nostore' | false;
  /** True for the routes a person with a forced flow may still reach (the plan's allow-list). */
  allowWhileForced?: boolean;
}

export interface FakeUser {
  me: Me;
  password: string;
  pin: string | null;
  active: boolean;
  /** The step this person must finish before anything else. */
  forced: ForcedState;
  /** What is still pending after the forced password is changed. */
  afterPassword: ForcedState;
  /** Bumped by a password change: older tokens then answer `password_changed`. */
  passwordVersion: number;
}

export interface FakeToken {
  value: string;
  userId: number;
  deviceId: string | null;
  shared: boolean;
  passwordVersion: number;
  /** When set, the next request with this token answers 401 with this code and the token is deleted. */
  revoked: string | null;
}

export interface FakeDevice {
  deviceId: string;
  pushToken: string | null;
  /** The token that registered it. */
  bearer: string;
  active: boolean;
}

/** What `match` arguments see: both a request and a log entry have these. */
export interface RequestLike {
  method: Method;
  path: string;
  query: Record<string, string | string[]>;
  body: unknown;
  headers: Record<string, string>;
  bearer: string | null;
}

/** `'POST /exit-passes/:id'`, `'/exit-passes'` (any method), a RegExp on `"METHOD /path"`, or a function. */
export type Match = string | RegExp | ((request: RequestLike) => boolean);

export interface LoggedRequest extends RequestLike {
  /** Position in the log, from 0. */
  index: number;
  url: string;
  idempotencyKey: string | null;
  /** The staff id of the token's person, or null when there was no valid token. */
  staffId: string | null;
  /** The status the server answered; the real one even when the answer was then lost. */
  status: number;
  /** The body the server answered, or undefined. */
  response: unknown;
  /** True when the answer was replayed from an earlier request with the same `Idempotency-Key`. */
  replayed: boolean;
  /** True when a route handler ran (not a replay, not refused by auth, the forced flow, the version gate or a switch). */
  applied: boolean;
  /** True when the server answered but the answer never reached the app (`dropResponse`). */
  dropped: boolean;
}

interface Route {
  method: Method;
  pattern: string;
  regex: RegExp;
  names: string[];
  handler: Handler;
  options: Required<Pick<RouteOptions, 'auth' | 'allowWhileForced'>> & Pick<RouteOptions, 'idempotency'>;
}

interface StoredAnswer {
  hash: string;
  running: boolean;
  startedAt: number;
  status: number;
  body: unknown;
  headers: Record<string, string>;
  /** True when the answer carried a secret or was large: only the status is kept. */
  statusOnly: boolean;
}

interface FailRule {
  match: Match | undefined;
  reply: FakeReply;
  times: number;
}

interface DropRule {
  match: Match | undefined;
  times: number;
}

export interface FakeServerOptions {
  /** Which fixture people exist. Default: all six. `false` or `[]`: nobody (add your own with `addUser`). */
  users?: readonly RoleName[] | false;
  /** Register the built-in routes (sign-in, `/me`, settings, logout, devices, pulse, channel auth). Default true. */
  defaults?: boolean;
}

export type AppSettingsBody = {
  min_supported: { ios: string; android: string };
  latest: { ios: string; android: string };
  mode: 'native' | 'web';
  realtime: {
    versions: boolean;
    socket: boolean;
    scheme: string;
    host: string | null;
    port: number;
    key: string | null;
    poll_seconds: number;
  };
  signin: { password: boolean; pin: boolean; passkey: boolean; google: boolean; apple: boolean };
  uploads: { max_file_mb: number; max_image_mb: number };
  timezone: string;
  server_time: string;
  shared_idle_hours?: number;
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export interface FakeServer {
  /** Pass to `configureApi({ fetch })`. */
  readonly fetch: FetchLike;
  /** Everything the server received, oldest first. A request that never reached it (offline) is not in here. */
  readonly log: LoggedRequest[];
  /** Requests that failed because the server was switched offline, as `"METHOD /path"`. */
  readonly unreachable: string[];
  /** Errors thrown by route handlers (answered as 500 `server_error`). Empty in a healthy test. */
  readonly errors: unknown[];
  readonly users: Map<string, FakeUser>;
  readonly tokens: Map<string, FakeToken>;
  readonly devices: Map<string, FakeDevice>;
  /** The live body of `GET /settings/app`. Change it with `setSettings`. */
  readonly settings: AppSettingsBody;

  // ---- routes
  route(method: Method, pattern: string, response: RouteResponse, options?: RouteOptions): FakeServer;
  get(pattern: string, response: RouteResponse, options?: RouteOptions): FakeServer;
  post(pattern: string, response: RouteResponse, options?: RouteOptions): FakeServer;
  put(pattern: string, response: RouteResponse, options?: RouteOptions): FakeServer;
  patch(pattern: string, response: RouteResponse, options?: RouteOptions): FakeServer;
  delete(pattern: string, response: RouteResponse, options?: RouteOptions): FakeServer;

  // ---- people and tokens
  /** Adds (or replaces) a person who can sign in. `me` is a fixture role or a `Me`. */
  addUser(me: RoleName | Me, options?: { password?: string; pin?: string | null; forced?: ForcedState }): FakeUser;
  /** A person by role name or staff id; throws when unknown. */
  user(who: RoleName | string): FakeUser;
  /** Issues a token for the person as a sign-in would, and answers its value. */
  issueToken(who: RoleName | string, options?: { deviceId?: string; shared?: boolean }): string;
  /** The sign-in answer for a token the server issued. */
  loginPayload(token: string, options?: { deviceSecret?: string | null }): ReturnType<typeof loginPayloadFor>;
  setSettings(patch: DeepPartial<AppSettingsBody>): void;
  /** What `GET /sync/pulse` answers for a module (a number above the last one makes the app refetch). */
  setVersion(module: string, version: number, options?: { wide?: boolean }): void;

  // ---- switches
  /** Network down (`false`): every request fails like a dropped connection and never reaches the server. */
  setOnline(online: boolean): void;
  readonly online: boolean;
  /** The forced flow: `'first_login'` or `'new_pin'` for one person (default: everybody), `null` to clear it. */
  setForced(state: ForcedState, who?: RoleName | string, options?: { then?: ForcedState }): void;
  /**
   * The 401 switch: the next request of each matching token answers 401 with `code` (`unauthenticated`,
   * `account_inactive`, `password_changed` or `token_idle`) and the token is gone. Default: every token.
   */
  revoke(code?: string, who?: RoleName | string): void;
  /** The person's password changed elsewhere: their tokens answer 401 `password_changed` on the next request. */
  changePassword(who: RoleName | string, newPassword?: string): void;
  /** The person's account was switched off: their tokens answer 401 `account_inactive`. */
  deactivate(who: RoleName | string): void;
  /** The next `times` requests that match answer `reply` instead of running (after the auth rules). */
  failNext(reply: FakeReply, options?: { match?: Match; times?: number }): void;
  /** The next `times` matching requests run and are stored, but their answer is lost: the app sees a network error. */
  dropResponse(options?: { match?: Match; times?: number }): void;
  /** Forgets every `failNext` and `dropResponse` switch that has not been used up yet. */
  clearFailures(): void;
  /** When false, an `X-App-Version` below the settings' minimum no longer answers 426. Default true. */
  enforceMinVersion: boolean;

  // ---- reading what happened
  /** Log entries that match; with no argument, all of them. */
  requests(match?: Match): LoggedRequest[];
  /** Log entries whose route handler ran: what was really applied. */
  applied(match?: Match): LoggedRequest[];
}

// ---------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------

const WRITE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Keys in an answer's `data` that make it a secret: such an answer is never kept for replay (plan 5.5). */
const SECRET_KEYS = ['token', 'device_secret', 'reset_ticket', 'secret', 'otp', 'pin', 'password'];
const MAX_STORED_BYTES = 64 * 1024;
const IN_PROGRESS_MS = 60_000;

const compareVersions = (a: string, b: string): number => {
  const left = a.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergeDeep<T extends Record<string, unknown>>(target: T, patch: Record<string, unknown>): T {
  for (const [key, value] of Object.entries(patch)) {
    const current = (target as Record<string, unknown>)[key];
    if (isPlainObject(value) && isPlainObject(current)) mergeDeep(current, value);
    else (target as Record<string, unknown>)[key] = value;
  }
  return target;
}

function compilePattern(pattern: string): { regex: RegExp; names: string[] } {
  const names: string[] = [];
  const source = pattern
    .replace(/\/+$/, '')
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        names.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${source}/?$`), names };
}

function toMatcher(match: Match | undefined): (request: RequestLike) => boolean {
  if (match === undefined) return () => true;
  if (typeof match === 'function') return match;
  if (match instanceof RegExp) return (request) => match.test(`${request.method} ${request.path}`);
  const [first, ...rest] = match.trim().split(/\s+/);
  const hasMethod = rest.length > 0 && /^[A-Z]+$/.test(first);
  const pattern = hasMethod ? rest.join(' ') : match.trim();
  const { regex } = compilePattern(pattern);
  return (request) => (!hasMethod || request.method === first) && regex.test(request.path);
}

function parseQuery(raw: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  if (raw === '') return out;
  for (const pair of raw.split('&')) {
    if (pair === '') continue;
    const at = pair.indexOf('=');
    const decode = (text: string) => {
      try {
        return decodeURIComponent(text.replace(/\+/g, ' '));
      } catch {
        return text;
      }
    };
    const name = decode(at < 0 ? pair : pair.slice(0, at));
    const value = at < 0 ? '' : decode(pair.slice(at + 1));
    if (name.endsWith('[]')) {
      const key = name.slice(0, -2);
      const current = out[key];
      out[key] = Array.isArray(current) ? [...current, value] : [value];
    } else {
      out[name] = value;
    }
  }
  return out;
}

/** The text fields of a React Native `FormData` (its parts are `{fieldName, string}` or `{fieldName, uri, ...}`). */
function formFields(form: FormData): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const parts = (form as unknown as { getParts?: () => { fieldName: string; string?: string; uri?: string; name?: string }[] }).getParts?.();
  for (const part of parts ?? []) {
    if (typeof part.string === 'string') fields[part.fieldName] = part.string;
    else if (typeof part.uri === 'string') fields[part.fieldName] = { uri: part.uri, name: part.name ?? null };
  }
  return fields;
}

function isForm(value: unknown): value is FormData {
  return typeof FormData !== 'undefined' && value instanceof FormData;
}

function readBody(raw: unknown): { body: unknown; form: FormData | null } {
  if (raw === undefined || raw === null) return { body: null, form: null };
  if (isForm(raw)) return { body: formFields(raw), form: raw };
  if (typeof raw === 'string') {
    try {
      return { body: JSON.parse(raw), form: null };
    } catch {
      return { body: raw, form: null };
    }
  }
  return { body: raw, form: null };
}

function lowerCase(headers: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries((headers ?? {}) as Record<string, string>)) out[name.toLowerCase()] = String(value);
  return out;
}

function responseOf(status: number, body: unknown, headers: Record<string, string>): FetchResponseLike {
  const lower = lowerCase(headers);
  let text = '';
  if (body !== undefined) {
    text = JSON.stringify(body);
    if (!('content-type' in lower)) lower['content-type'] = 'application/json';
  }
  return {
    status,
    headers: { get: (name: string) => lower[name.toLowerCase()] ?? null },
    text: async () => text,
  };
}

/** True for the answers the server keeps for replay: 2xx, 400, 403 (not "recent auth"), 404, 409 conflict/stale, 422. */
function isFinalAnswer(status: number, body: unknown): boolean {
  if (status >= 200 && status < 300) return true;
  const error = isPlainObject(body) && isPlainObject(body.error) ? body.error : {};
  if (status === 400 || status === 404 || status === 422) return true;
  if (status === 403) return error.reason !== 'recent_auth_required';
  if (status === 409) return error.code === 'conflict' || error.code === 'stale';
  return false;
}

function carriesSecret(body: unknown): boolean {
  if (!isPlainObject(body) || !isPlainObject(body.data)) return false;
  return SECRET_KEYS.some((key) => key in (body.data as Record<string, unknown>));
}

function normaliseStaffId(staffId: unknown): string {
  return typeof staffId === 'string' ? staffId.trim().toUpperCase() : '';
}

// ---------------------------------------------------------------------------------------------------------
// The server
// ---------------------------------------------------------------------------------------------------------

export function createFakeServer(options: FakeServerOptions = {}): FakeServer {
  const routes: Route[] = [];
  const log: LoggedRequest[] = [];
  const unreachable: string[] = [];
  const errors: unknown[] = [];
  const users = new Map<string, FakeUser>();
  const tokens = new Map<string, FakeToken>();
  const devices = new Map<string, FakeDevice>();
  const trusted = new Map<number, string>();
  const idempotency = new Map<string, StoredAnswer>();
  const versions: Record<string, number> = {};
  const wide = new Set<string>();
  const failRules: FailRule[] = [];
  const dropRules: DropRule[] = [];
  let counter = 0;
  let online = true;

  const settings: AppSettingsBody = {
    min_supported: { ios: '0.0.0', android: '0.0.0' },
    latest: { ios: '3.0.0', android: '3.0.0' },
    mode: 'native',
    realtime: { versions: false, socket: false, scheme: 'https', host: null, port: 443, key: null, poll_seconds: 30 },
    signin: { password: true, pin: true, passkey: false, google: false, apple: false },
    uploads: { max_file_mb: 20, max_image_mb: 5 },
    timezone: 'Indian/Maldives',
    server_time: '2026-11-23T10:00:00+05:00',
  };

  const nextValue = (prefix: string): string => {
    counter += 1;
    return `${prefix}-${counter}`;
  };

  // ---- people --------------------------------------------------------------------------------------------

  function find(who: RoleName | string): FakeUser {
    const direct = users.get(normaliseStaffId(who));
    if (direct) return direct;
    const role = ROLE_NAMES.find((name) => name === who);
    const byRole = role ? [...users.values()].find((user) => user.me.user.staff_id === roleStaffId(role)) : undefined;
    if (byRole) return byRole;
    throw new Error(`fakeServer: no such person "${who}"`);
  }

  function roleStaffId(role: RoleName): string {
    return meFixture(role).user.staff_id;
  }

  function addUser(me: RoleName | Me, userOptions: { password?: string; pin?: string | null; forced?: ForcedState } = {}): FakeUser {
    const body = typeof me === 'string' ? meFixture(me) : me;
    const user: FakeUser = {
      me: body,
      password: userOptions.password ?? FIXTURE_PASSWORD,
      pin: userOptions.pin ?? null,
      active: true,
      forced: userOptions.forced ?? body.forced,
      afterPassword: null,
      passwordVersion: 1,
    };
    users.set(normaliseStaffId(body.user.staff_id), user);
    return user;
  }

  function userOfToken(token: FakeToken): FakeUser | null {
    return [...users.values()].find((user) => user.me.user.id === token.userId) ?? null;
  }

  function issueToken(who: RoleName | string, tokenOptions: { deviceId?: string; shared?: boolean } = {}): string {
    const user = find(who);
    const deviceId = tokenOptions.deviceId ?? null;
    // Issue = delete this person's tokens with the same device id, then create (plan 5.8).
    if (deviceId !== null) {
      for (const [value, existing] of tokens) {
        if (existing.userId === user.me.user.id && existing.deviceId === deviceId) tokens.delete(value);
      }
    }
    const value = nextValue(`fake-token-${user.me.user.id}`);
    tokens.set(value, {
      value,
      userId: user.me.user.id,
      deviceId,
      shared: tokenOptions.shared ?? user.me.shared_device,
      passwordVersion: user.passwordVersion,
      revoked: null,
    });
    return value;
  }

  function meOf(user: FakeUser, token: FakeToken): Me {
    return { ...user.me, forced: user.forced, shared_device: token.shared, capabilities: [...user.me.capabilities] };
  }

  // ---- routes --------------------------------------------------------------------------------------------

  function route(method: Method, pattern: string, response: RouteResponse, routeOptions: RouteOptions = {}): FakeServer {
    const handler: Handler =
      typeof response === 'function' ? (response as Handler) : () => response;
    const { regex, names } = compilePattern(pattern);
    // A later registration of the same method and pattern replaces the earlier one (a test overriding a default).
    const existing = routes.findIndex((r) => r.method === method && r.pattern === pattern);
    const entry: Route = {
      method,
      pattern,
      regex,
      names,
      handler,
      options: {
        auth: routeOptions.auth ?? true,
        allowWhileForced: routeOptions.allowWhileForced ?? false,
        idempotency: routeOptions.idempotency,
      },
    };
    if (existing >= 0) routes.splice(existing, 1, entry);
    else routes.push(entry);
    return server;
  }

  // ---- the request pipeline -----------------------------------------------------------------------------

  function consume<T extends { match: Match | undefined; times: number }>(rules: T[], request: RequestLike): T | null {
    for (const rule of rules) {
      if (rule.times > 0 && toMatcher(rule.match)(request)) {
        rule.times -= 1;
        return rule;
      }
    }
    return null;
  }

  function versionGate(request: FakeRequest): FakeReply | null {
    // The portal exempts the settings read and the reachability ping.
    if (!server.enforceMinVersion || request.path === '/settings/app' || request.path === '/ping') return null;
    const version = request.headers['x-app-version'];
    if (!version) return null;
    const platform = /\(android/i.test(request.headers['user-agent'] ?? '') ? 'android' : 'ios';
    const minimum = settings.min_supported[platform];
    return compareVersions(version, minimum) < 0 ? apiError('upgrade_required', 'Please update the app to keep using it.', 426) : null;
  }

  /** The auth, active-token and forced-flow rules of the `v1.auth` group. Answers a refusal, or null to go on. */
  function authenticate(request: FakeRequest, matched: Route): FakeReply | null {
    const bearer = request.bearer;
    if (!bearer) return apiError('unauthenticated', 'Please sign in again.', 401);
    const token = tokens.get(bearer);
    if (!token) return apiError('unauthenticated', 'Please sign in again.', 401);
    const user = userOfToken(token);
    if (token.revoked !== null) {
      const code = token.revoked;
      tokens.delete(bearer);
      return apiError(code, 'Please sign in again.', 401);
    }
    if (!user || !user.active) {
      tokens.delete(bearer);
      return apiError('account_inactive', 'This account is not active.', 401);
    }
    if (token.passwordVersion !== user.passwordVersion) {
      tokens.delete(bearer);
      return apiError('password_changed', 'Your password was changed. Please sign in again.', 401);
    }
    request.token = token;
    request.user = user;
    if (user.forced && !matched.options.allowWhileForced) {
      const message = user.forced === 'first_login' ? 'Choose a new password first.' : 'Choose a new PIN first.';
      return apiError(user.forced, message, 409);
    }
    return null;
  }

  async function runWithIdempotency(
    request: FakeRequest,
    matched: Route,
    entry: LoggedRequest,
    execute: () => Promise<FakeReply>,
  ): Promise<FakeReply> {
    const mode = matched.options.idempotency;
    const isWrite = WRITE_METHODS.has(request.method);
    if (mode === 'required' && isWrite && !request.idempotencyKey) {
      return apiError('bad_request', 'An Idempotency-Key header is required.', 400);
    }
    if (mode === false || !isWrite || !request.idempotencyKey || !request.user) return execute();

    const scoped = `${request.user.me.user.id}:${request.idempotencyKey}`;
    const hash = `${request.method} ${request.path}?${JSON.stringify(request.query)} ${JSON.stringify(request.body)}`;
    const stored = idempotency.get(scoped);
    if (stored) {
      if (stored.hash !== hash) return apiError('idempotency_key_reused', 'That request key was used for a different request.', 422);
      if (stored.running && Date.now() - stored.startedAt < IN_PROGRESS_MS) {
        return apiError('idempotency_in_progress', 'That request is still being processed.', 409, { headers: { 'Retry-After': '2' } });
      }
      if (!stored.running) {
        entry.replayed = true;
        const headers = { ...stored.headers, 'Idempotent-Replay': 'true' };
        if (stored.statusOnly) return reply(stored.status, { data: null, meta: { replayed: true, refetch: true } }, headers);
        return reply(stored.status, stored.body, headers);
      }
    }

    idempotency.set(scoped, { hash, running: true, startedAt: Date.now(), status: 0, body: undefined, headers: {}, statusOnly: false });
    const answer = await execute();
    const keep = isFinalAnswer(answer.status, answer.body);
    if (!keep) {
      idempotency.delete(scoped);
      return answer;
    }
    const statusOnly =
      mode === 'nostore' || carriesSecret(answer.body) || JSON.stringify(answer.body ?? '').length > MAX_STORED_BYTES;
    idempotency.set(scoped, {
      hash,
      running: false,
      startedAt: Date.now(),
      status: answer.status,
      body: statusOnly ? undefined : answer.body,
      headers: statusOnly ? {} : { ...answer.headers },
      statusOnly,
    });
    return answer;
  }

  async function handle(url: string, init: RequestInit): Promise<FetchResponseLike> {
    const method = String(init.method ?? 'GET').toUpperCase() as Method;
    const marker = url.indexOf('/api/v1');
    const rest = marker >= 0 ? url.slice(marker + '/api/v1'.length) : url.replace(/^[a-z]+:\/\/[^/]+/i, '');
    const [rawPath, rawQuery = ''] = rest.split('?');
    const path = rawPath === '' ? '/' : rawPath;

    if (init.signal?.aborted) {
      const aborted = new Error('Aborted');
      aborted.name = 'AbortError';
      throw aborted;
    }
    if (!online) {
      unreachable.push(`${method} ${path}`);
      throw new TypeError('Network request failed');
    }

    const headers = lowerCase(init.headers);
    const { body, form } = readBody(init.body);
    const authorization = headers.authorization ?? '';
    const bearer = /^Bearer\s+(.+)$/i.exec(authorization)?.[1] ?? null;
    const request: FakeRequest = {
      method,
      path,
      url,
      query: parseQuery(rawQuery),
      params: {},
      headers,
      body,
      form,
      bearer,
      token: null,
      user: null,
      idempotencyKey: headers['idempotency-key'] ?? null,
    };
    const entry: LoggedRequest = {
      index: log.length,
      method,
      path,
      url,
      query: request.query,
      headers,
      body,
      bearer,
      idempotencyKey: request.idempotencyKey,
      staffId: null,
      status: 0,
      response: undefined,
      replayed: false,
      applied: false,
      dropped: false,
    };
    log.push(entry);

    const answer = await answerFor(request, entry);
    entry.status = answer.status;
    entry.response = answer.body;
    entry.staffId = request.user?.me.user.staff_id ?? null;

    if (consume(dropRules, request)) {
      entry.dropped = true;
      throw new TypeError('Network request failed');
    }
    // One tick, so that two calls made together are in flight together, as on a real network.
    await Promise.resolve();
    return responseOf(answer.status, answer.body, answer.headers);
  }

  async function answerFor(request: FakeRequest, entry: LoggedRequest): Promise<FakeReply> {
    const sameShape = routes.filter((candidate) => candidate.regex.test(request.path));
    if (sameShape.length === 0) return apiError('not_found', "We couldn't find that.", 404);
    const matched = sameShape.find((candidate) => candidate.method === request.method);
    if (!matched) return apiError('bad_request', 'That method is not allowed here.', 405, { reason: 'method_not_allowed' });

    // The portal's version check is a route middleware: it only runs on a matched route.
    const gate = versionGate(request);
    if (gate) return gate;

    const found = matched.regex.exec(request.path);
    matched.names.forEach((name, i) => {
      request.params[name] = decodeURIComponent(found?.[i + 1] ?? '');
    });

    if (matched.options.auth) {
      const refusal = authenticate(request, matched);
      if (refusal) return refusal;
    }

    return runWithIdempotency(request, matched, entry, async () => {
      const forced = consume(failRules, request);
      if (forced) return forced.reply;
      entry.applied = true;
      try {
        const result = await matched.handler(request, server);
        if (isFakeReply(result)) return result;
        if (result === undefined || result === null) return noContent();
        return ok(result);
      } catch (error) {
        entry.applied = false;
        errors.push(error);
        return apiError('server_error', 'Something went wrong. Please try again.', 500);
      }
    });
  }

  // ---- the server object ---------------------------------------------------------------------------------

  const server: FakeServer = {
    fetch: ((url, init) => handle(url, init ?? {})) as FetchLike,
    log,
    unreachable,
    errors,
    users,
    tokens,
    devices,
    settings,
    enforceMinVersion: true,
    get online() {
      return online;
    },

    route,
    get: (pattern, response, o) => route('GET', pattern, response, o),
    post: (pattern, response, o) => route('POST', pattern, response, o),
    put: (pattern, response, o) => route('PUT', pattern, response, o),
    patch: (pattern, response, o) => route('PATCH', pattern, response, o),
    delete: (pattern, response, o) => route('DELETE', pattern, response, o),

    addUser,
    user: find,
    issueToken,
    loginPayload(tokenValue, payloadOptions = {}) {
      const token = tokens.get(tokenValue);
      if (!token) throw new Error('fakeServer: unknown token');
      const user = userOfToken(token);
      if (!user) throw new Error('fakeServer: the token has no person');
      return loginPayloadFor(meOf(user, token), { token: tokenValue, deviceSecret: payloadOptions.deviceSecret ?? null, forced: user.forced });
    },
    setSettings(patch) {
      mergeDeep(settings as unknown as Record<string, unknown>, patch as Record<string, unknown>);
    },
    setVersion(module, version, versionOptions = {}) {
      versions[module] = version;
      if (versionOptions.wide) wide.add(module);
      else wide.delete(module);
    },

    setOnline(next) {
      online = next;
    },
    setForced(state, who, forcedOptions = {}) {
      const targets = who === undefined ? [...users.values()] : [find(who)];
      for (const user of targets) {
        user.forced = state;
        user.afterPassword = forcedOptions.then ?? null;
      }
    },
    revoke(code = 'unauthenticated', who) {
      const userId = who === undefined ? null : find(who).me.user.id;
      for (const token of tokens.values()) {
        if (userId === null || token.userId === userId) token.revoked = code;
      }
    },
    changePassword(who, newPassword) {
      const user = find(who);
      user.passwordVersion += 1;
      if (newPassword !== undefined) user.password = newPassword;
    },
    deactivate(who) {
      find(who).active = false;
    },
    failNext(failure, failOptions = {}) {
      failRules.push({ match: failOptions.match, reply: failure, times: failOptions.times ?? 1 });
    },
    dropResponse(dropOptions = {}) {
      dropRules.push({ match: dropOptions.match, times: dropOptions.times ?? 1 });
    },
    clearFailures() {
      failRules.length = 0;
      dropRules.length = 0;
    },

    requests: (match) => log.filter(toMatcher(match)),
    applied: (match) => log.filter((entry) => entry.applied && toMatcher(match)(entry)),
  };

  // ---- built-in routes ------------------------------------------------------------------------------------

  if (options.defaults !== false) registerDefaults();
  if (options.users !== false) for (const role of options.users ?? ROLE_NAMES) addUser(role);

  function deviceOf(body: unknown): { id: string | null; shared: boolean } {
    const device = isPlainObject(body) && isPlainObject(body.device) ? body.device : {};
    return { id: typeof device.id === 'string' ? device.id : null, shared: device.shared === true };
  }

  function bad(fields: Record<string, string[]>): FakeReply {
    return apiError('validation_failed', 'Please check the form.', 422, { fields });
  }

  function registerDefaults(): void {
    route('GET', '/settings/app', () => ok(settings), { auth: false });

    route(
      'POST',
      '/auth/login',
      (request) => {
        const body = isPlainObject(request.body) ? request.body : {};
        const user = users.get(normaliseStaffId(body.user_id));
        if (!user || !user.active || user.password !== body.password) {
          return bad({ user_id: ['The provided credentials are incorrect.'] });
        }
        const device = deviceOf(body);
        const shared = user.me.shared_device || device.shared;
        const value = issueToken(user.me.user.staff_id, { deviceId: device.id ?? undefined, shared });
        // A phone that is not shared keeps one PIN trust value per person; a shared phone has none (plan 5.8).
        let deviceSecret: string | null = null;
        if (!shared) {
          deviceSecret = nextValue('fake-secret');
          trusted.set(user.me.user.id, deviceSecret);
        }
        return ok(loginPayloadFor({ ...user.me, shared_device: shared }, { token: value, deviceSecret, forced: user.forced }));
      },
      { auth: false },
    );

    route(
      'POST',
      '/auth/pin',
      (request) => {
        const body = isPlainObject(request.body) ? request.body : {};
        const user = users.get(normaliseStaffId(body.user_id));
        const secret = typeof body.device_secret === 'string' ? body.device_secret : null;
        if (!user || !user.active || user.pin === null || user.me.shared_device || secret === null || trusted.get(user.me.user.id) !== secret) {
          return apiError('validation_failed', 'PIN is not set up for this ID on this phone.', 422, { reason: 'pin_unavailable' });
        }
        if (body.pin !== user.pin) return apiError('validation_failed', 'That PIN is not right.', 422, { fields: { pin: ['That PIN is not right.'] }, tries_left: 4 });
        const device = deviceOf(body);
        const value = issueToken(user.me.user.staff_id, { deviceId: device.id ?? undefined, shared: false });
        return ok(loginPayloadFor(user.me, { token: value, deviceSecret: null, forced: user.forced }));
      },
      { auth: false },
    );

    route(
      'POST',
      '/auth/logout',
      (request) => {
        if (request.bearer) {
          tokens.delete(request.bearer);
          for (const [id, device] of devices) if (device.bearer === request.bearer) devices.delete(id);
        }
        return noContent();
      },
      { allowWhileForced: true },
    );

    route('GET', '/me', (request) => ok(meOf(request.user as FakeUser, request.token as FakeToken)), { allowWhileForced: true });

    route(
      'PUT',
      '/devices/:id',
      (request) => {
        const body = isPlainObject(request.body) ? request.body : {};
        const pushToken = typeof body.push_token === 'string' ? body.push_token : null;
        devices.set(request.params.id, { deviceId: request.params.id, pushToken, bearer: request.bearer ?? '', active: true });
        return ok({ id: request.params.id, active: true });
      },
      { allowWhileForced: true },
    );

    route(
      'DELETE',
      '/devices/:id',
      (request) => {
        devices.delete(request.params.id);
        return noContent();
      },
      { allowWhileForced: true },
    );

    route(
      'POST',
      '/auth/first-login/password',
      (request) => {
        const user = request.user as FakeUser;
        const body = isPlainObject(request.body) ? request.body : {};
        if (user.forced !== 'first_login') return apiError('conflict', 'A new password is not needed.', 409, { reason: 'first_login_not_required' });
        if (body.current_password !== user.password) return bad({ current_password: ['That is not your current password.'] });
        const next = typeof body.password === 'string' ? body.password : '';
        if (next.length < 8) return bad({ password: ['The password must be at least 8 characters.'] });
        if (next !== body.password_confirmation) return bad({ password: ['The password confirmation does not match.'] });
        user.password = next;
        user.passwordVersion += 1;
        // The token that changed the password is re-signed; every other token of this person is now out of date.
        (request.token as FakeToken).passwordVersion = user.passwordVersion;
        user.forced = user.afterPassword;
        user.afterPassword = null;
        return ok({ forced: user.forced });
      },
      { allowWhileForced: true },
    );

    route(
      'POST',
      '/auth/pin/new',
      (request) => {
        const user = request.user as FakeUser;
        const body = isPlainObject(request.body) ? request.body : {};
        if (user.forced !== 'new_pin') return apiError('conflict', 'A new PIN is not needed.', 409, { reason: 'pin_not_required' });
        if (typeof body.pin !== 'string' || !/^\d{4,6}$/.test(body.pin)) return bad({ pin: ['The PIN must be 4 to 6 digits.'] });
        if (body.pin !== body.pin_confirmation) return bad({ pin: ['The PIN confirmation does not match.'] });
        user.pin = body.pin;
        user.forced = null;
        const deviceSecret = nextValue('fake-secret');
        trusted.set(user.me.user.id, deviceSecret);
        return ok({ forced: null, device_secret: deviceSecret });
      },
      { allowWhileForced: true, idempotency: 'nostore' },
    );

    route('GET', '/sync/pulse', () => ok({ versions: { ...versions }, wide: [...wide], poll_seconds: settings.realtime.poll_seconds }));

    route(
      'POST',
      '/broadcasting/auth',
      (request) => {
        const body = isPlainObject(request.body) ? request.body : {};
        const user = request.user as FakeUser;
        if (body.channel_name !== `private-user.${user.me.user.id}`) return apiError('forbidden', "You don't have access to this.", 403);
        // The channel authorisation answers the bare `{auth}` shape, not the envelope.
        return reply(200, { auth: `fake-app-key:${nextValue('signature')}` });
      },
      { idempotency: false },
    );

    route('GET', '/inbox/counts', () => ok({ counts: {}, badge: 0, rows: [] }));
  }

  return server;
}

