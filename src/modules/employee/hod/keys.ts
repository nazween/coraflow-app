import { EMPLOYEE_HOD_ROOT, employeeKeys } from '../shared';

/**
 * Query keys of the head-of-department screens. Every key starts with `['employee', 'hod']` (`EMPLOYEE_HOD_ROOT`), so the
 * module's notice handler, the status change and `refreshEmployees()` make all of them stale with one key, and so that the
 * optimistic status change (`status.ts`) knows a list under this root shows Active people only.
 *
 *   ['employee', 'hod', 'list', {q}]         the department's Active people (one query per search text)
 *   ['employee', 'hod', 'birthdays']         this month's and next month's birthdays
 *   ['employee', 'hod', 'detail', id]        one person of the department, in any status
 */
export const hodKeys = {
  list: (q: string) => ['employee', 'hod', 'list', { q: q.trim() }] as const,
  birthdays: () => ['employee', 'hod', 'birthdays'] as const,
  /** `detail` of the module's own keys turns "501" and 501 into one number, so a route param and a notice id give one key. */
  detail: (id: string | number) => [...EMPLOYEE_HOD_ROOT, 'detail', employeeKeys.detail(id)[2]] as const,
};
