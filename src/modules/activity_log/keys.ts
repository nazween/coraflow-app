import type { ModuleQueryKey } from '@/lib/query';
import { keys } from '@/lib/query';

/**
 * Query keys of the Activity log module. Every key starts with `activity_log` (master plan section 9.4):
 *   ['activity_log', 'list', {log: 'users' | 'signins', q}]   one query per log and search text (infinite, newest first)
 *   ['activity_log', 'trail', type, id]                       the trail of one trip, event or attendance sheet
 *
 * The module has no notices (the logs are written by the website and by sign-ins, nothing pushes a change), so a person
 * sees new rows by pulling to refresh or by opening the screen again.
 */
export const activityLogKeys = keys('activity_log');

export type LogKind = 'users' | 'signins';

/** The list key of one log and one (already trimmed) search text. An empty text is a key of its own, not a missing one. */
export function logListKey(log: LogKind, q: string): ModuleQueryKey {
  return activityLogKeys.list({ log, q });
}

/** The key of one trail. `id` stays text, as it came from the route. */
export function trailKey(type: string, id: string): ModuleQueryKey {
  return activityLogKeys.custom('trail', type, id);
}
