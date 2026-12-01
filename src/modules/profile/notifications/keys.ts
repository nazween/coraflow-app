import { keys } from '@/lib/query';

/**
 * The query key of "Notifications & sounds" (plan section 9.4). It starts with the module id and sits next to the profile's own:
 *
 *   ['profile', 'push-preferences']   GET /me/push-preferences: the sound choice and the notification groups
 *
 * It is kept in memory only (`persist: false`): a save sends the whole muted list, so it must be built from what the server said in
 * this run, never from a copy restored from the disk.
 */
export const pushPreferencesKeys = keys('profile');

export function pushPreferencesKey() {
  return pushPreferencesKeys.custom('push-preferences');
}
