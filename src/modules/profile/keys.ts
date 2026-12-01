import type { QueryKey } from '@tanstack/react-query';

import { keys } from '@/lib/query';

/**
 * The query keys of the Profile module (plan section 9.4). Every key starts with `profile`:
 *
 *   ['profile', 'detail']      GET /me/profile: the person's own record (kept on the disk, it is theirs alone)
 *
 * The sign-in and security screens (task A-APP-41) keep their own keys under `['profile', 'security']`; nothing here touches them.
 */
export const profileKeys = keys('profile');

export const PROFILE_MODULE = 'profile';

/** The one read of this module: the full profile. The Me tab and the full profile screen share it, so one request serves both. */
export function detailKey() {
  return profileKeys.custom('detail');
}

/**
 * What a change notice refreshes. A `profile` notice, and the `me` notice the portal sends after every profile write (the
 * shell reads `/me` again for that one), both mean "read the profile again".
 */
export function profileNoticeKeys(): QueryKey[] {
  return [detailKey()];
}
