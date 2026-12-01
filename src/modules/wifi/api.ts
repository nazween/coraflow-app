/**
 * The calls of the WiFi access module (wave A plan 3.5). Every answer is checked with a zod schema before a screen sees it.
 *
 *   GET  /wifi                          the person's own state (no row is created); Cache-Control: no-store
 *   POST /wifi/reset                    202 {status: "pending_sync"}; 422 while one is in progress; 429 with Retry-After
 *   POST /wifi/devices/{mac}/sign-out   202 {mac, signing_out}; 404 for a device that is not theirs; 429 with Retry-After
 *   POST /wifi/device-requests {reason} 201 {id, requested_limit, status, created_at}; 422 (reason 5 to 500, or at the maximum)
 *
 * Writes need a connection and are never queued: a reset or a sign-out that waited in the outbox for hours would act on a
 * code the person no longer means. Each call carries a new Idempotency-Key (the client makes it).
 *
 * The code is secret: it is never logged here, and a schema failure throws a plain error that holds none of the answer.
 */
import { api, type ApiMeta } from '@/lib/api';

import {
  requestAnswerSchema,
  resetAnswerSchema,
  wifiAnswerSchema,
  type RequestAnswer,
  type WifiAnswer,
} from './schemas';
import type { WifiDevice, WifiPendingRequest, WifiState, WifiStatus } from './types';

const BASE = '/wifi';

/** The website's format of an address: six pairs of hex digits joined by ":" or "-". The route 404s on anything else. */
const MAC_FORMAT = /^[0-9A-Fa-f]{2}([:-][0-9A-Fa-f]{2}){5}$/;

/** True when the server can sign this address out. */
export function isSignableMac(mac: string | null | undefined): mac is string {
  return typeof mac === 'string' && MAC_FORMAT.test(mac);
}

const STATUSES: readonly WifiStatus[] = ['none', 'active', 'pending_sync', 'failed'];

function statusOf(answer: WifiAnswer, code: string | null): WifiStatus {
  const sent = STATUSES.find((status) => status === answer.status);
  if (sent) return sent;
  // A status this app does not know (a newer server): treat it as the plain state it can be told from the code.
  return code !== null ? 'active' : 'none';
}

function partsOf(answer: WifiAnswer, code: string | null): string[] {
  if (code === null) return [];
  const parts = (answer.code_parts ?? []).filter((part) => part !== '');
  // The parts must spell the code. If they do not (an older server), show the code as one piece.
  return parts.length > 0 && parts.join('') === code ? parts : [code];
}

function deviceOf(raw: WifiAnswer['devices'][number], index: number): WifiDevice {
  const mac = typeof raw.mac === 'string' && raw.mac.trim() !== '' ? raw.mac.trim() : null;
  const since = raw.since ?? null;
  const name = typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name.trim() : 'Device';
  return {
    key: mac !== null ? mac.toUpperCase() : `device-${index}-${name}-${since ?? ''}`,
    mac,
    macTail: raw.mac_tail ?? null,
    name,
    since,
    signingOut: raw.signing_out === true,
  };
}

function pendingOf(answer: WifiAnswer): WifiPendingRequest | null {
  const pending = answer.device_request.pending;
  return pending ? { id: pending.id, requestedLimit: pending.requested_limit, createdAt: pending.created_at ?? null } : null;
}

/** Turns the checked answer into the shape the screens use. Exported for the tests. */
export function toWifiState(answer: WifiAnswer): WifiState {
  const code = typeof answer.code === 'string' && answer.code !== '' ? answer.code : null;
  const devices = answer.devices.map(deviceOf);
  return {
    hasCode: answer.has_code && code !== null,
    status: statusOf(answer, code),
    code,
    parts: partsOf(answer, code),
    rotatedAt: answer.rotated_at ?? null,
    deviceLimit: answer.device_limit,
    maxDevices: answer.max_devices,
    devices,
    devicesUsed: answer.devices_used ?? devices.length,
    resets: { limit: answer.resets.limit, left: Math.max(0, answer.resets.left), retryAfter: answer.resets.retry_after ?? null },
    request: { pending: pendingOf(answer), canRequest: answer.device_request.can_request, atMaximum: answer.device_request.at_maximum },
    isApprover: answer.is_approver === true,
    pendingRequests: answer.pending_requests ?? 0,
  };
}

/** The person's own WiFi state. Throws a plain error (no detail) when the answer is not what the server promised. */
export async function fetchWifi(signal?: AbortSignal): Promise<{ data: WifiState; meta: ApiMeta }> {
  const result = await api.get<unknown>(BASE, { signal });
  const parsed = wifiAnswerSchema.safeParse(result.data);
  if (!parsed.success) throw new Error('The WiFi answer was not understood.');
  return { data: toWifiState(parsed.data), meta: result.meta };
}

/** Asks for a new code. The answer is 202: the on-site machine applies it within about a minute. */
export async function resetCode(): Promise<void> {
  const result = await api.post<unknown>(`${BASE}/reset`);
  resetAnswerSchema.safeParse(result.data);
}

/** Signs one device out of the person's code. `mac` must pass `isSignableMac`. */
export async function signOutDevice(mac: string): Promise<void> {
  if (!isSignableMac(mac)) throw new TypeError('That device cannot be signed out.');
  // The characters of a valid address (hex digits, ":" and "-") need no escaping in a path.
  await api.post<unknown>(`${BASE}/devices/${mac}/sign-out`);
}

/**
 * Asks IT for one more device. The answer is the new request, or null when the server sent it in a shape this app does not
 * know (the request was made all the same, so the caller reads the state again instead of failing).
 */
export async function requestDevice(reason: string): Promise<RequestAnswer | null> {
  const result = await api.post<unknown>(`${BASE}/device-requests`, { reason });
  const parsed = requestAnswerSchema.safeParse(result.data);
  return parsed.success ? parsed.data : null;
}
