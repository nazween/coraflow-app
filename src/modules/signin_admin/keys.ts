import type { QueryKey } from '@tanstack/react-query';

import { keys } from '@/lib/query';

/** The query keys of the Sign-in methods module. Every key starts with the module id (plan section 9.4). */
export const signinAdminKeys = keys('signin_admin');

/**
 * What a change notice makes stale. The server sends none for this module (it tells the person whose methods changed,
 * through `me`), but a manifest `onNotice` is cheap to get right: a notice with an id refreshes that person's state, one
 * without refreshes every person's.
 */
export function signinAdminNoticeKeys(id: number | string | null): QueryKey[] {
  return id === null ? [[...signinAdminKeys.custom('detail')]] : [[...signinAdminKeys.detail(id)]];
}
