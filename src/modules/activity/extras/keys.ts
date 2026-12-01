/**
 * The query keys of part 2. They live under the activity's detail key, as part 1's README asks, so a notice about the
 * activity makes them stale too:
 *
 *   ['activity', 'detail', id, 'attendance']       who was marked present (one activity)
 *   ['activity', 'attendees', {q}]                 an attendee search (never written to the phone)
 */
import type { QueryKey } from '@tanstack/react-query';

import type { ChangeNotice } from '@/lib/modules';
import type { DetailId, ModuleQueryKey } from '@/lib/query';

import { activityDetailKey, activityKeys } from '../keys';

/** Who was marked present at one activity. The answer is the envelope `{data: Participant[], meta}`. */
export function attendanceKey(id: DetailId): ModuleQueryKey {
  return [...activityDetailKey(id), 'attendance'];
}

/** The employees an attendee search found for the text. */
export function attendeeSearchKey(q: string): ModuleQueryKey {
  return activityKeys.custom('attendees', { q });
}

/**
 * What a notice about the attendance of an activity (`attendance`: changed, with the activity's id) makes stale on top of
 * part 1's keys. The detail key of the same id already holds it by prefix; it is named here so that the rule is plain.
 */
export function attendanceNoticeKeys(notice: ChangeNotice): QueryKey[] {
  if (notice.entity !== 'attendance' || notice.id === null || notice.id === undefined) return [];
  return [[...attendanceKey(notice.id)]];
}
