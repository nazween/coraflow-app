/**
 * The head-of-department calls of the Employees module (`/hod/employees`, wave D section 5.1, rows EMP-11 to EMP-14). The
 * server scopes every one of them to the caller's own department: a person of another department answers 404, the same as
 * a person who does not exist. Reads go through the HR zod mappers (the answers have the same shapes); writes need a
 * connection and call the client directly, except the status change, which waits in the outbox for its five seconds of Undo
 * (`requestStatusChange` from `../shared`, called with `hodStatusPath(id)`).
 *
 * Private data: nothing here logs a person, an answer or a body.
 */
import { api, newIdempotencyKey } from '@/lib/api';
import type { CursorPageMeta } from '@/lib/query';

import {
  avatarAnswerSchema,
  parseEmployeeDetail,
  parseEmployeeList,
  type EmployeeDetail,
  type EmployeeListItem,
  type RequestBody,
} from '../shared';
import { parseBirthdays, type Birthday } from './schemas';

/** How many people one page of the list holds. */
export const HOD_PAGE_SIZE = 25;

export interface HodListMeta extends CursorPageMeta {
  /** Everyone the search matches, not only this page. */
  total?: number;
}

/**
 * The `?query` of a list call: an empty search is left out. The list is always the department's Active people, so there is
 * no status or department to send (the server ignores them anyway).
 */
export function hodListQuery(q: string, cursor?: string) {
  const search = q.trim();
  return { q: search === '' ? undefined : search, cursor, limit: HOD_PAGE_SIZE };
}

/** GET /hod/employees: one page of the department's Active people. */
export async function fetchHodPage(
  q: string,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: EmployeeListItem[]; meta: HodListMeta }> {
  const { data, meta } = await api.get<unknown, HodListMeta>('/hod/employees', { query: hodListQuery(q, cursor), signal });
  return { data: parseEmployeeList(data), meta };
}

/** GET /hod/employees/birthdays: this month and next, soonest first. Not paged. */
export async function fetchBirthdays(signal?: AbortSignal): Promise<Birthday[]> {
  const { data } = await api.get<unknown>('/hod/employees/birthdays', { signal });
  return parseBirthdays(data);
}

/** GET /hod/employees/{id}, in any status. The id comes from the route, so it is encoded: a crafted link cannot reach another path. */
export async function fetchHodEmployee(id: number | string, signal?: AbortSignal): Promise<EmployeeDetail> {
  const { data } = await api.get<unknown>(`/hod/employees/${encodeURIComponent(String(id))}`, { signal });
  return parseEmployeeDetail(data);
}

/** POST /hod/employees: add a person to the caller's department. The key makes a retry harmless; the answer is the detail. */
export async function createHodEmployee(body: RequestBody, idempotencyKey: string = newIdempotencyKey()): Promise<EmployeeDetail> {
  const { data } = await api.post<unknown>('/hod/employees', body, { idempotencyKey });
  return parseEmployeeDetail(data);
}

/** PATCH /hod/employees/{id}: change what is in `body`. The server needs the position in every change. */
export async function updateHodEmployee(
  id: number | string,
  body: RequestBody,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<EmployeeDetail> {
  const { data } = await api.patch<unknown>(`/hod/employees/${encodeURIComponent(String(id))}`, body, { idempotencyKey });
  return parseEmployeeDetail(data);
}

/** POST /hod/employees/{id}/avatar: the photo, in the multipart field `image`. */
export async function uploadHodAvatar(
  id: number | string,
  form: FormData,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<{ avatar_url: string | null }> {
  const { data } = await api.upload<unknown>(`/hod/employees/${encodeURIComponent(String(id))}/avatar`, form, { idempotencyKey });
  return avatarAnswerSchema.parse(data ?? {});
}

/** The outbox path of a status change. The body is `{status}`; the key is the outbox entry's id. */
export function hodStatusPath(id: number | string): string {
  return `/hod/employees/${encodeURIComponent(String(id))}/status`;
}
