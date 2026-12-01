import type { QueryKey } from '@tanstack/react-query';

import { keys } from '@/lib/query';

/** The query keys of the Departments module. Every key starts with the module id (plan section 9.4). */
export const departmentKeys = keys('department');

/**
 * What a change to the list of departments makes stale: the list itself, and the two other places that pick from it
 * (the department chooser of the Employees form and the Careers form). Those two are named by key only: modules never
 * import each other. The manifest's `onNotice` returns this, and the screen uses it after its own writes, so the phone
 * that made the change refreshes the same queries a notice from another phone would.
 */
export function departmentNoticeKeys(): QueryKey[] {
  return [
    [...departmentKeys.list()],
    ['employee', 'options'],
    ['career', 'options'],
  ];
}
