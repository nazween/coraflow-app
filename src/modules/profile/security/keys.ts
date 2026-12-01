import type { QueryKey } from '@tanstack/react-query';

import { keys } from '@/lib/query';

/**
 * The query key of the sign-in and security screen (plan section 9.4). It starts with the module id and sits next to the
 * profile's own `['profile', 'detail']`:
 *
 *   ['profile', 'security']    GET /me/security: the PIN state, the passkeys, the Google and Apple connections and whether the
 *                              last full sign-in is still fresh. It is never written to the disk (`persist: false`): a
 *                              passkey list and the e-mail of a connected account belong to the screen, not to a cache file.
 *
 * The screen refetches it after every write it makes. The portal's `me/profile/updated` notice (sent after each security write,
 * also from the website's own sign-in methods page when that is hooked later) may return `securityNoticeKeys()` from the
 * profile manifest's `onNotice` to refresh a screen that is open on another device.
 */
export const securityKeys = keys('profile');

/** The one read of this screen. */
export function securityKey() {
  return securityKeys.custom('security');
}

/** What a notice about the person's sign-in methods refreshes. */
export function securityNoticeKeys(): QueryKey[] {
  return [securityKey()];
}
