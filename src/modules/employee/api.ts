/**
 * The HR calls of the Employees module (`/hr/employees`, wave D section 5.1). Every read goes through a zod mapper
 * (`schemas.ts`), so a screen only ever sees the shapes it declares. Writes need a connection and call the client directly,
 * except the status change, which waits in the outbox so that it can be undone for five seconds (`status.ts`).
 *
 * HR data: nothing here logs a person, an answer or a body.
 */
import { api, newIdempotencyKey } from '@/lib/api';
import type { CursorPageMeta } from '@/lib/query';

import {
  avatarAnswerSchema,
  buildPasswordResetBody,
  parseCheckAnswer,
  parseEmployeeDetail,
  parseEmployeeList,
  parseEmployeeOptions,
  parsePasswordResetAnswer,
  type CheckAnswer,
  type EmployeeDetail,
  type EmployeeListItem,
  type EmployeeOptions,
  type PasswordResetAnswer,
  type PasswordResetInput,
  type RequestBody,
} from './schemas';

/** How many people one page of the list holds. */
export const PAGE_SIZE = 25;

export type ListStatus = 'active' | 'inactive';
export type Verification = 'verified' | 'unverified';

/** The filters of the HR list, named as in the query string. They are also the second part of the list's query key. */
export interface EmployeeListFilters {
  status: ListStatus;
  /** Name, staff ID or position. Empty means no search. */
  q: string;
  /** Exact department name, or empty for every department. */
  department: string;
  verification: Verification | '';
}

export const DEFAULT_LIST_FILTERS: EmployeeListFilters = { status: 'active', q: '', department: '', verification: '' };

/** The `?query` of a list call: an empty filter is left out. */
export function listQuery(filters: EmployeeListFilters, cursor?: string) {
  const q = filters.q.trim();
  return {
    status: filters.status,
    q: q === '' ? undefined : q,
    department: filters.department === '' ? undefined : filters.department,
    verification: filters.verification === '' ? undefined : filters.verification,
    cursor,
    limit: PAGE_SIZE,
  };
}

export interface EmployeeListMeta extends CursorPageMeta {
  /** Everyone the filters match, not only this page. */
  total?: number;
}

/** GET /hr/employees: one page of the list. */
export async function fetchEmployeePage(
  filters: EmployeeListFilters,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: EmployeeListItem[]; meta: EmployeeListMeta }> {
  const { data, meta } = await api.get<unknown, EmployeeListMeta>('/hr/employees', { query: listQuery(filters, cursor), signal });
  return { data: parseEmployeeList(data), meta };
}

/** GET /hr/employees/options: departments, roles, genders, the switches and the staff-ID rule. */
export async function fetchEmployeeOptions(signal?: AbortSignal): Promise<EmployeeOptions> {
  const { data } = await api.get<unknown>('/hr/employees/options', { signal });
  return parseEmployeeOptions(data);
}

/** GET /hr/employees/{id}. The id comes from the route, so it is encoded: a crafted link cannot reach another path. */
export async function fetchEmployee(id: number | string, signal?: AbortSignal): Promise<EmployeeDetail> {
  const { data } = await api.get<unknown>(`/hr/employees/${encodeURIComponent(String(id))}`, { signal });
  return parseEmployeeDetail(data);
}

/** POST /hr/employees/check: is the staff ID, email or phone number already taken? Not a write. */
export async function checkEmployee(
  fields: { staff_id?: string; email?: string; phone_number?: string },
  signal?: AbortSignal,
): Promise<CheckAnswer> {
  const { data } = await api.post<unknown>('/hr/employees/check', fields, { signal });
  return parseCheckAnswer(data);
}

/** POST /hr/employees: add a person. The key makes a retry harmless; the answer is the new person's detail. */
export async function createEmployee(body: RequestBody, idempotencyKey: string = newIdempotencyKey()): Promise<EmployeeDetail> {
  const { data } = await api.post<unknown>('/hr/employees', body, { idempotencyKey });
  return parseEmployeeDetail(data);
}

/** PATCH /hr/employees/{id}: change what is in `body`. */
export async function updateEmployee(
  id: number | string,
  body: RequestBody,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<EmployeeDetail> {
  const { data } = await api.patch<unknown>(`/hr/employees/${id}`, body, { idempotencyKey });
  return parseEmployeeDetail(data);
}

/** POST /hr/employees/{id}/avatar: the photo, in the multipart field `image`. */
export async function uploadEmployeeAvatar(
  id: number | string,
  form: FormData,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<{ avatar_url: string | null }> {
  const { data } = await api.upload<unknown>(`/hr/employees/${id}/avatar`, form, { idempotencyKey });
  return avatarAnswerSchema.parse(data ?? {});
}

/** DELETE /hr/employees/{id}: gone for good. The server compares `confirm_staff_id` with the person's staff ID. */
export async function deleteEmployee(
  id: number | string,
  confirmStaffId: string,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<void> {
  await api.delete(`/hr/employees/${id}`, { body: { confirm_staff_id: confirmStaffId.trim() }, idempotencyKey });
}

/** POST /hr/employees/{id}/password-reset. The answer never holds a password (decision D1). */
export async function resetEmployeePassword(
  id: number | string,
  input: PasswordResetInput,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<PasswordResetAnswer> {
  const { data } = await api.post<unknown>(`/hr/employees/${id}/password-reset`, buildPasswordResetBody(input), { idempotencyKey });
  return parsePasswordResetAnswer(data);
}

/** The outbox path of a status change. The body is `{status}`; the key is the outbox entry's id. */
export function statusPath(id: number | string): string {
  return `/hr/employees/${id}/status`;
}
