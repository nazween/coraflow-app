import { useApiQuery, type CursorPageMeta } from '@/lib/query';

import type { EmployeeDetail } from '../shared';
import { fetchBirthdays, fetchHodEmployee } from './api';
import { hodKeys } from './keys';
import type { Birthday } from './schemas';

/**
 * One person of the department, by `users.id`, in any status. A person of another department is a 404. The result stays
 * off the disk (`persist: false`), as every employee query does.
 */
export function useHodEmployee(id: string | number, enabled = true) {
  return useApiQuery<EmployeeDetail, CursorPageMeta, EmployeeDetail>(
    hodKeys.detail(id),
    async ({ signal }) => ({ data: await fetchHodEmployee(id, signal) }),
    { persist: false, enabled, select: (page) => page.data },
  );
}

/** The department's upcoming birthdays. Off the disk, like every employee query. */
export function useHodBirthdays(enabled = true) {
  return useApiQuery<Birthday[], CursorPageMeta, Birthday[]>(
    hodKeys.birthdays(),
    async ({ signal }) => ({ data: await fetchBirthdays(signal) }),
    { persist: false, enabled, select: (page) => page.data },
  );
}
