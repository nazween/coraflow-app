/**
 * The calls of the Service charge module (wave C plan section 11, rows SC-01 to SC-05). Every answer is read through a schema of
 * `schemas.ts` before a screen sees it. The reference for every path and shape is docs/coraflow-native/api-v1/service-charge.md on
 * the portal. Paths are relative to /api/v1.
 *
 *   GET    /service-charge                 {current_month, latest, months[6], can_manage}                  (SC-01)
 *   GET    /service-charge/current         {has_data, month, month_name, amount, currency}                 (SC-02)
 *   GET    /admin/service-charge?page=     rows with created_by and updated_by, + meta {page, per_page, total} (SC-03)
 *   POST   /admin/service-charge           {month, amount, notes} -> {charge, created}; 201 new, 200 changed   (SC-04)
 *   DELETE /admin/service-charge/{id}      204                                                           (SC-05)
 *
 * The two reads are for everybody who is signed in. The three manager routes need `service_charge.manage`: without it the server
 * answers 403. The two writes need an `Idempotency-Key` (plan section 5.5): the screen keeps one key per write for as long as the
 * server has not answered (`retryKey.ts`), so a press after a lost answer replays the first answer, and nobody is told twice about
 * an amount. Without a key the client makes a new one for each call.
 *
 * SAFETY: a save whose amount is new or changed notifies every active staff member, in the app and by push. That is the website's
 * own rule and the server applies it; this file only sends the save.
 */
import { api, type ApiMeta } from '@/lib/api';
import type { ApiFetched } from '@/lib/query';

import {
  parseCurrentCharge,
  parseManageMeta,
  parseManageRows,
  parseSaveAnswer,
  parseServiceCharge,
  type CurrentCharge,
  type ManagedMonth,
  type ManagePageMeta,
  type SaveAnswer,
  type SaveMonthBody,
  type ServiceCharge,
} from './schemas';

/** The last six months, the latest amount, this month and the manage rule. */
export const SERVICE_CHARGE_PATH = '/service-charge';
/** The newest amount: the first paint of the hero and of the Home card. */
export const CURRENT_PATH = '/service-charge/current';
/** The manager's list, and the save. The delete is this path plus the month's id. */
export const MANAGE_PATH = '/admin/service-charge';

/** The delete of one month, by its id. */
export function monthPath(id: number): string {
  return `${MANAGE_PATH}/${id}`;
}

/** GET /service-charge */
export async function fetchServiceCharge(signal?: AbortSignal): Promise<ApiFetched<ServiceCharge, ApiMeta>> {
  const result = await api.get<unknown>(SERVICE_CHARGE_PATH, { signal });
  return { data: parseServiceCharge(result.data), meta: result.meta };
}

/** GET /service-charge/current */
export async function fetchCurrent(signal?: AbortSignal): Promise<ApiFetched<CurrentCharge, ApiMeta>> {
  const result = await api.get<unknown>(CURRENT_PATH, { signal });
  return { data: parseCurrentCharge(result.data), meta: result.meta };
}

/** GET /admin/service-charge?page=: one page of the months, newest first, twelve to a page. */
export async function fetchManagePage(page: number, signal?: AbortSignal): Promise<ApiFetched<ManagedMonth[], ManagePageMeta>> {
  const result = await api.get<unknown, Record<string, unknown>>(MANAGE_PATH, { query: { page }, signal });
  return { data: parseManageRows(result.data), meta: parseManageMeta(result.meta) };
}

/**
 * How long the phone waits for the answer of a save. The client's usual 20 s is too short for this one call: the server saves the
 * month and then, inside the same request, tells every active staff member with one push request per device, and answers only after
 * the last of them. A phone that gave up sooner would report a failed save that the server made, while everybody is told. One minute
 * is the longest wait the client knows (its limit for an upload). The real duration of a save is for C-QA-01 to time.
 */
export const SAVE_TIMEOUT_MS = 60_000;

/**
 * POST /admin/service-charge: adds a month, or replaces the amount and notes of one that is recorded. The answer says which of the
 * two it was. Whether everybody is told is the server's decision: the same amount with new notes tells nobody. The call waits
 * longer than the client's default, because the telling happens before the answer (`SAVE_TIMEOUT_MS`).
 */
export async function saveMonth(body: SaveMonthBody, idempotencyKey?: string): Promise<SaveAnswer> {
  const result = await api.post<unknown>(MANAGE_PATH, body, { idempotencyKey, timeoutMs: SAVE_TIMEOUT_MS });
  return parseSaveAnswer(result.data);
}

/** DELETE /admin/service-charge/{id}: removes a month. Tells nobody, so the client's usual time limit is enough. 404 when it is already gone. */
export async function deleteMonth(id: number, idempotencyKey?: string): Promise<void> {
  await api.delete<unknown>(monthPath(id), { idempotencyKey });
}
