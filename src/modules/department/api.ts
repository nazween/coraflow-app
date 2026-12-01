/**
 * The calls of the Departments module (wave D plan section 5.2). Every answer is checked with a zod schema before a
 * screen sees it. All four endpoints need `department.manage`; the server refuses anyone else with a 403.
 *
 *   GET    /hr/departments               [{id, name, staff_count}]
 *   POST   /hr/departments               {name}   -> 201 {id, name, staff_count}; 409 conflict (reason duplicate)
 *   PATCH  /hr/departments/{id}          {name}   -> {id, name, staff_count, staff_on_old_name}; 422 (reason duplicate)
 *   DELETE /hr/departments/{id}[?force=true]      -> 204; 409 conflict (reason in_use, staff_count) without force
 *
 * Writes carry a new Idempotency-Key on every call (the client makes it). That matters for the forced delete: the first
 * answer, a 409, is stored under its key, so the repeat with `force=true` must not reuse it.
 */
import { api, isApiError, type ApiMeta } from '@/lib/api';

import {
  departmentListSchema,
  departmentSchema,
  renamedDepartmentSchema,
  type Department,
  type RenamedDepartment,
} from './schemas';

const BASE = '/hr/departments';

/** The list, in the order the server sends (name order, letter case ignored). */
export async function fetchDepartments(signal?: AbortSignal): Promise<{ data: Department[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(BASE, { signal });
  return { data: departmentListSchema.parse(result.data), meta: result.meta };
}

/** Adds a department. A name that exists already is a 409 (see `isDuplicateName`). */
export async function addDepartment(name: string): Promise<Department> {
  const result = await api.post<unknown>(BASE, { name });
  return departmentSchema.parse(result.data);
}

/** Renames a department. People keep the old name on their profiles: the answer says how many in `staff_on_old_name`. */
export async function renameDepartment(id: number, name: string): Promise<RenamedDepartment> {
  const result = await api.patch<unknown>(`${BASE}/${id}`, { name });
  return renamedDepartmentSchema.parse(result.data);
}

/**
 * Deletes a department. While Active people still carry its name the server answers 409 `in_use` (see `isInUse`);
 * `force: true` sends `?force=true` and deletes anyway. Nobody's profile is changed either way.
 */
export async function deleteDepartment(id: number, options: { force?: boolean } = {}): Promise<void> {
  await api.delete<null>(`${BASE}/${id}`, options.force ? { query: { force: 'true' } } : {});
}

/**
 * The name is taken. The server says so with a 409 `conflict` when adding and with a 422 `validation_failed` when
 * renaming, both with `reason: duplicate`.
 */
export function isDuplicateName(error: unknown): boolean {
  return isApiError(error) && error.reason === 'duplicate' && (error.status === 409 || error.status === 422);
}

/** A delete without force that the server refused because people still carry the name. */
export function isInUse(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && error.reason === 'in_use';
}

/** The number of people the server counted in a 409 `in_use`, or null when it did not say. */
export function staffCountOf(error: unknown): number | null {
  if (!isApiError(error)) return null;
  const raw = error.extra.staff_count;
  if (typeof raw === 'string' ? raw.trim() === '' : typeof raw !== 'number') return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
}
