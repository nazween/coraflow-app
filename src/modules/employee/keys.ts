import { keys } from '@/lib/query';

/**
 * Query keys of the Employees module. Every key starts with `employee` (master plan section 9.4):
 *   ['employee', 'list', {status, q, department, verification}]   the HR list (one query per filter set)
 *   ['employee', 'detail', id]                                    one person
 *   ['employee', 'options']                                       the pick lists of the forms
 *   ['employee', 'hod', ...]                                      the head-of-department screens (task D-APP-02)
 */
export const employeeKeys = keys('employee');

export const EMPLOYEE_MODULE = 'employee';

/** The pick lists of the add and edit forms (departments, roles, statuses, genders, switches, staff-ID pattern). */
export function employeeOptionsKey() {
  return employeeKeys.custom('options');
}

/** The root of every key of the head-of-department screens, so one invalidation refreshes all of them. */
export const EMPLOYEE_HOD_ROOT = ['employee', 'hod'] as const;
