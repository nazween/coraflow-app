/**
 * One typed function per endpoint the auth core uses, all on top of src/lib/api. They only talk to the
 * server: storing tokens, state changes and events belong to session.ts.
 *
 * Answers are read defensively. The server is ours, but an answer that has lost a field (or a cached copy of
 * `me` written by an older build) must become a clear failure, never a crash two screens later.
 */
import { api, ApiError } from '@/lib/api';

import type {
  AppSettings,
  FirstLoginPasswordRequest,
  ForcedState,
  LoginPayload,
  LoginRequest,
  Me,
  MeUser,
  NewPinAnswer,
  NewPinRequest,
  PinLoginRequest,
  PinState,
  SessionUser,
  SigninState,
} from './types';

// ---------------------------------------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const optionalText = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const flag = (value: unknown): boolean => value === true || value === 1;

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function forcedOf(value: unknown): ForcedState {
  return value === 'first_login' || value === 'new_pin' ? value : null;
}

const PIN_STATES: readonly PinState[] = ['none', 'active', 'locked', 'reset', 'unavailable'];

/** A sign-in person: id, staff id and name are required, the rest may be missing. */
function parseSessionUser(value: unknown): SessionUser | null {
  if (!isObject(value)) return null;
  const id = finite(value.id);
  const staffId = text(value.staff_id);
  const name = text(value.name);
  if (id === null || staffId === null || staffId === '' || name === null) return null;
  return {
    id,
    staff_id: staffId,
    name,
    role: optionalText(value.role),
    department: optionalText(value.department),
    position: optionalText(value.position),
    avatar_url: text(value.avatar_url) ?? '',
  };
}

function parseSignin(value: unknown): SigninState {
  const source = isObject(value) ? value : {};
  const pin = PIN_STATES.find((state) => state === source.pin) ?? 'none';
  const prompt = source.prompt === 'pin' || source.prompt === 'passkey' ? source.prompt : null;
  const nullableFlag = (item: unknown): boolean | null => (typeof item === 'boolean' ? item : null);
  return { pin, passkeys: finite(source.passkeys), google: nullableFlag(source.google), apple: nullableFlag(source.apple), prompt };
}

/** The answer of GET /me, or null when it is not one. Capabilities are sorted and made unique. */
export function parseMe(value: unknown): Me | null {
  if (!isObject(value)) return null;
  const user = parseSessionUser(value.user);
  if (!user || !isObject(value.user)) return null;
  const meUser: MeUser = {
    ...user,
    email: optionalText(value.user.email),
    executive_office: flag(value.user.executive_office),
  };
  const versions = isObject(value.versions) ? value.versions : {};
  return {
    user: meUser,
    forced: forcedOf(value.forced),
    shared_device: flag(value.shared_device),
    signin: parseSignin(value.signin),
    capabilities: [...new Set(strings(value.capabilities))].sort(),
    quick_actions: strings(value.quick_actions),
    versions: { me: finite(versions.me) ?? 0, settings: finite(versions.settings) ?? 0 },
  };
}

/** The answer of a sign-in call, or null when it is not one (no token, or no person). */
export function parseLoginPayload(value: unknown): LoginPayload | null {
  if (!isObject(value)) return null;
  const token = text(value.token);
  const user = parseSessionUser(value.user);
  if (token === null || token === '' || !user) return null;
  return {
    token,
    token_type: text(value.token_type) ?? 'Bearer',
    forced: forcedOf(value.forced),
    device_secret: optionalText(value.device_secret),
    shared_device: flag(value.shared_device),
    user,
  };
}

function versionPair(value: unknown): { ios: string; android: string } {
  const source = isObject(value) ? value : {};
  return { ios: text(source.ios) ?? '0.0.0', android: text(source.android) ?? '0.0.0' };
}

/** The answer of GET /settings/app. Missing switches read as off, so a half-answer never turns a feature on. */
export function parseAppSettings(value: unknown): AppSettings | null {
  if (!isObject(value)) return null;
  const realtime = isObject(value.realtime) ? value.realtime : {};
  const signin = isObject(value.signin) ? value.signin : {};
  const uploads = isObject(value.uploads) ? value.uploads : {};
  const idleHours = finite(value.shared_idle_hours);
  return {
    min_supported: versionPair(value.min_supported),
    latest: versionPair(value.latest),
    mode: value.mode === 'web' ? 'web' : 'native',
    realtime: {
      versions: flag(realtime.versions),
      socket: flag(realtime.socket),
      scheme: text(realtime.scheme) ?? 'https',
      host: optionalText(realtime.host),
      port: finite(realtime.port) ?? 443,
      key: optionalText(realtime.key),
      poll_seconds: finite(realtime.poll_seconds) ?? 30,
    },
    signin: {
      password: signin.password !== false,
      pin: signin.pin !== false,
      passkey: flag(signin.passkey),
      google: flag(signin.google),
      apple: flag(signin.apple),
    },
    uploads: { max_file_mb: finite(uploads.max_file_mb) ?? 20, max_image_mb: finite(uploads.max_image_mb) ?? 5 },
    timezone: text(value.timezone) ?? 'Indian/Maldives',
    server_time: text(value.server_time) ?? '',
    ...(idleHours !== null && idleHours > 0 ? { shared_idle_hours: idleHours } : {}),
  };
}

function unreadable(): ApiError {
  return new ApiError({ status: 500, code: 'server_error', message: 'The server sent an answer the app could not read.' });
}

// ---------------------------------------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------------------------------------

/** POST /auth/login: staff id and password. */
export async function postLogin(body: LoginRequest): Promise<LoginPayload> {
  const { data } = await api.post<unknown>('/auth/login', body);
  const payload = parseLoginPayload(data);
  if (!payload) throw unreadable();
  return payload;
}

/**
 * POST /auth/pin: staff id, PIN and this phone's device secret. 422 with reason `pin_unavailable`, 422 with
 * `fields.pin` and `extra.tries_left`, 409 `conflict` with reason `pin_locked`.
 */
export async function postPinLogin(body: PinLoginRequest): Promise<LoginPayload> {
  const { data } = await api.post<unknown>('/auth/pin', body);
  const payload = parseLoginPayload(data);
  if (!payload) throw unreadable();
  return payload;
}

// ---------------------------------------------------------------------------------------------------------
// Forced flows
// ---------------------------------------------------------------------------------------------------------

/** POST /auth/first-login/password. Answers what is still pending: `new_pin` or null. */
export async function postFirstLoginPassword(body: FirstLoginPasswordRequest): Promise<ForcedState> {
  const { data } = await api.post<unknown>('/auth/first-login/password', body);
  if (!isObject(data)) throw unreadable();
  return forcedOf(data.forced);
}

/**
 * POST /auth/pin/new. A replayed answer (data null, meta.refetch true) comes back as `replayed: true` with no
 * secret: the caller re-reads /me.
 */
export async function postNewPin(body: NewPinRequest): Promise<NewPinAnswer> {
  const { data, meta } = await api.post<unknown>('/auth/pin/new', body);
  if (data === null || data === undefined) {
    if (isObject(meta) && (meta.refetch === true || meta.replayed === true)) {
      return { forced: null, device_secret: null, replayed: true };
    }
    throw unreadable();
  }
  if (!isObject(data)) throw unreadable();
  return { forced: forcedOf(data.forced), device_secret: optionalText(data.device_secret), replayed: false };
}

// ---------------------------------------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------------------------------------

/** GET /me with the current session's token. */
export async function getMe(): Promise<Me> {
  const { data } = await api.get<unknown>('/me');
  const me = parseMe(data);
  if (!me) throw unreadable();
  return me;
}

/** GET /settings/app. Public: no token needed. */
export async function getAppSettings(): Promise<AppSettings> {
  const { data } = await api.get<unknown>('/settings/app');
  const settings = parseAppSettings(data);
  if (!settings) throw unreadable();
  return settings;
}

export interface EndedSessionCall {
  /** The bearer of the session being ended, sent as it is. */
  token: string;
  timeoutMs: number;
}

/**
 * POST /auth/logout with an explicit bearer and no events. A 401 for this token can never sign the current
 * person out. 204 on success.
 */
export async function postLogout(call: EndedSessionCall): Promise<void> {
  await api.request('POST', '/auth/logout', { token: call.token, silent: true, timeoutMs: call.timeoutMs });
}

/** DELETE /devices/{id}: switches this phone's push row off. Explicit bearer, no events. */
export async function deleteDevice(deviceId: string, call: EndedSessionCall): Promise<void> {
  await api.request('DELETE', `/devices/${encodeURIComponent(deviceId)}`, {
    token: call.token,
    silent: true,
    timeoutMs: call.timeoutMs,
  });
}
