/**
 * The approver's calls (wave A plan 3.5, task A-BE-51). Every answer is checked with a zod schema before a screen sees it.
 *
 *   GET  /wifi/device-requests?status=pending            the requests waiting, newest first, cursor paged
 *   POST /wifi/device-requests/{id}/approve | /reject    through the outbox, after the Undo window (see `decisionEntry`)
 *   GET  /wifi/admin/codes?q=                            at most 50 rows, no paging; each row also holds a plain code, which is dropped here
 *   GET  /wifi/admin/users/{staffId}                     one person's code state
 *   POST /wifi/admin/users/{staffId}/reset               202; also creates the code of a person who has none
 *   POST /wifi/admin/codes/{id}/reset                    202 {id, status}
 *   POST /wifi/admin/codes/{id}/mac-lock {enabled}       202 {id, status, mac_lock}; a new code is issued and every device signed out
 *
 * Other people's codes are secret: nothing here logs one, a schema failure throws a plain error that holds none of the answer,
 * and the list's rows are mapped without the code. The three writes need a connection and are never queued: a reset that
 * waited in a queue for hours would act on a code the approver no longer means.
 */
import type { z } from 'zod';

import { api, type ApiMeta } from '@/lib/api';
import type { EnqueueInput } from '@/lib/outbox';

import type { WifiStatus } from '../types';
import { REQUEST_APPROVE_KIND, REQUEST_REJECT_KIND } from './constants';
import { codeRowSchema, macLockAnswerSchema, requestRowSchema, userStateSchema, type personSchema } from './schemas';
import type { AdminCodeRow, AdminUserCode, WifiPerson, WifiRequest } from './types';

const REQUESTS_PATH = '/wifi/device-requests';
const CODES_PATH = '/wifi/admin/codes';
const USERS_PATH = '/wifi/admin/users';

/** The website's own rule for the route: letters, digits, underscore and hyphen, 1 to 50 characters. Anything else is a 404 there. */
const STAFF_ID_FORMAT = /^[A-Za-z0-9_-]{1,50}$/;

/** True when the server has a route for this staff ID. */
export function isRoutableStaffId(staffId: string | null | undefined): staffId is string {
  return typeof staffId === 'string' && STAFF_ID_FORMAT.test(staffId.trim());
}

const STATUSES: readonly WifiStatus[] = ['none', 'active', 'pending_sync', 'failed'];

/** A status this app does not know (a newer server) reads as the quiet one that the rest of the answer allows. */
function statusOf(value: string | null | undefined, fallback: WifiStatus): WifiStatus {
  return STATUSES.find((status) => status === value) ?? fallback;
}

function personOf(raw: z.infer<typeof personSchema>): WifiPerson {
  const avatar = typeof raw.avatar_url === 'string' && raw.avatar_url.trim() !== '' ? raw.avatar_url : null;
  const department = typeof raw.department === 'string' && raw.department.trim() !== '' ? raw.department : null;
  return { id: raw.id, staffId: raw.staff_id, name: raw.name, avatarUrl: avatar, department };
}

/** Turns one checked row into the app's request. Exported for the tests. */
export function toRequest(raw: z.infer<typeof requestRowSchema>): WifiRequest {
  return {
    id: raw.id,
    person: personOf(raw.person),
    currentLimit: raw.current_limit,
    requestedLimit: raw.requested_limit,
    reason: raw.reason,
    status: raw.status,
    createdAt: raw.created_at ?? null,
    reviewedAt: raw.reviewed_at ?? null,
  };
}

/** Turns one checked row of the codes list into the app's row, without the code. Exported for the tests. */
export function toCodeRow(raw: z.infer<typeof codeRowSchema>): AdminCodeRow {
  return {
    id: raw.id,
    person: personOf(raw.person),
    deviceLimit: raw.device_limit,
    macLock: raw.mac_lock,
    devicesOnline: Math.max(0, raw.devices_online),
    status: statusOf(raw.status, 'active'),
    lastRotatedAt: raw.last_rotated_at ?? null,
  };
}

/** Turns the checked state of one person into the app's. Exported for the tests. */
export function toUserCode(raw: z.infer<typeof userStateSchema>): AdminUserCode {
  const code = typeof raw.code === 'string' && raw.code !== '' ? raw.code : null;
  const exists = raw.exists === true;
  return {
    id: exists && typeof raw.id === 'number' ? raw.id : null,
    exists,
    code: exists ? code : null,
    deviceLimit: exists && typeof raw.device_limit === 'number' ? raw.device_limit : null,
    devicesOnline: Math.max(0, raw.devices_online ?? 0),
    macLock: raw.mac_lock === true,
    status: exists ? statusOf(raw.status, code !== null ? 'active' : 'none') : 'none',
    error: typeof raw.error === 'string' && raw.error.trim() !== '' ? raw.error : null,
    lastRotatedAt: raw.last_rotated_at ?? null,
  };
}

/** Checks a list answer row by row. A bad row fails the whole list: a request must never go missing without a sign. */
function parseRows<S extends z.ZodTypeAny>(schema: S, data: unknown, what: string): z.infer<S>[] {
  if (!Array.isArray(data)) throw new Error(`The ${what} answer was not understood.`);
  return data.map((row) => {
    const parsed = schema.safeParse(row);
    // The message never holds the row: a row of the codes list carries a plain code.
    if (!parsed.success) throw new Error(`The ${what} answer was not understood.`);
    return parsed.data as z.infer<S>;
  });
}

/** One page of the pending requests. `cursor` is the previous page's `meta.next_cursor`. */
export async function fetchRequests(
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: WifiRequest[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(REQUESTS_PATH, { query: { status: 'pending', cursor }, signal });
  return { data: parseRows(requestRowSchema, result.data, 'requests').map(toRequest), meta: result.meta };
}

/** The staff WiFi codes list for a search text (empty: the most recent changes). At most 50 rows, never with a code. */
export async function searchCodes(q: string, signal?: AbortSignal): Promise<{ data: AdminCodeRow[]; meta: ApiMeta }> {
  const text = q.trim();
  const result = await api.get<unknown>(CODES_PATH, { query: { q: text === '' ? undefined : text }, signal });
  return { data: parseRows(codeRowSchema, result.data, 'codes').map(toCodeRow), meta: result.meta };
}

function userPath(staffId: string): string {
  const id = staffId.trim();
  if (!isRoutableStaffId(id)) throw new TypeError('That staff ID has no WiFi page.');
  return `${USERS_PATH}/${id}`;
}

/** One person's code state. Throws a plain error (no detail) when the answer is not what the server promised. */
export async function fetchUserCode(
  staffId: string,
  signal?: AbortSignal,
): Promise<{ data: AdminUserCode; meta: ApiMeta }> {
  const result = await api.get<unknown>(userPath(staffId), { signal });
  const parsed = userStateSchema.safeParse(result.data);
  if (!parsed.success) throw new Error('The WiFi answer was not understood.');
  return { data: toUserCode(parsed.data), meta: result.meta };
}

/** Asks for a new code for this person; with no code row yet it makes one. The answer holds the old code and is not read. */
export async function resetUserCode(staffId: string): Promise<void> {
  await api.post<unknown>(`${userPath(staffId)}/reset`);
}

/** Asks for a new code for this code row. */
export async function resetCodeById(id: number): Promise<void> {
  await api.post<unknown>(`${CODES_PATH}/${Math.trunc(id)}/reset`);
}

/** Turns the MAC lock of this code row on or off. The portal issues a new code and signs every device out. Answers the lock as set. */
export async function setMacLock(id: number, enabled: boolean): Promise<boolean> {
  const result = await api.post<unknown>(`${CODES_PATH}/${Math.trunc(id)}/mac-lock`, { enabled });
  const parsed = macLockAnswerSchema.safeParse(result.data);
  return parsed.success && typeof parsed.data.mac_lock === 'boolean' ? parsed.data.mac_lock : enabled;
}

export type DecisionKind = 'approve' | 'reject';

/** The outbox entry of an approval or a rejection (the caller adds `notBefore`). */
export function decisionEntry(kind: DecisionKind, requestId: number): Omit<EnqueueInput, 'notBefore'> {
  return {
    module: 'wifi',
    kind: kind === 'approve' ? REQUEST_APPROVE_KIND : REQUEST_REJECT_KIND,
    method: 'POST',
    path: `${REQUESTS_PATH}/${Math.trunc(requestId)}/${kind}`,
  };
}

/** The request id at the end of an entry's path (`/wifi/device-requests/12/approve`), or null. */
export function requestIdOfPath(path: string): number | null {
  const match = /^\/wifi\/device-requests\/(\d+)\/(?:approve|reject)$/.exec(path);
  return match ? Number(match[1]) : null;
}

/** Which way an entry decides: its kind. */
export function decisionOfKind(kind: string): DecisionKind | null {
  if (kind === REQUEST_APPROVE_KIND) return 'approve';
  if (kind === REQUEST_REJECT_KIND) return 'reject';
  return null;
}
