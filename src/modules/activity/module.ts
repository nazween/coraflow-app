import { defineModule, type ChangeNotice } from '@/lib/modules';

// Part 2 (import and attendance): importing the registration plugs "Attendance" into the detail's slot (`slots.ts`).
import './extras/register';
import { attendanceNoticeKeys } from './extras/keys';
import { attendanceOutbox } from './extras/outbox';
import { activityNoticeKeys } from './keys';
import { activityOutbox } from './outbox';

/**
 * Activities, part 1 (ACT-01 to ACT-07, wave B plan 3.5): the calendar month with a dot per activity and the chosen day's
 * list under it, the List tab (upcoming and past), Today, one activity, and for a manager adding, editing, deleting and moving
 * (by dragging a row onto a day of the grid, or by "Move to..."). Part 2 (task B-APP-10, ACT-08 to ACT-12, in `extras/`) adds
 * importing a file (`/m/activity/import`) and the attendance of an activity (`/m/activity/[id]/attendance`: who was marked
 * present, marking a person, removing a mark); it fills the slot in `slots.ts` and adds its own link, notice keys and outbox kinds
 * to this manifest.
 *
 * There is no `quickAction`: Home's `activities` and `todays_activities` tiles are named by the server and open `/m/activity`.
 * There is no push for activities (none exists on the website).
 *
 * A notice about an activity (`activity`: created, updated, deleted, moved, imported; `attendance`: changed) makes the lists and
 * the activity stale (the default) and Home's summary with them, because Home counts today's activities. A notice about the
 * attendance of an activity also makes that activity's attendance list stale.
 *
 * The four outbox kinds of part 1 are the writes: `create`, `update`, `delete` and `move` change the cached activities at once and
 * are put back, with the server's sentence in a toast, when the server refuses them. Part 2 adds `attendance_add` and
 * `attendance_remove`: marking a person present and taking a mark away, with the same optimistic change and the same put-back.
 */
export default defineModule({
  id: 'activity',
  title: 'Activities',
  icon: 'sparkle',
  group: 'everyday',
  order: 70,
  entry: '/m/activity',
  menuCap: 'activity.menu',
  keywords: ['sport', 'fun', 'yoga'],
  onNotice: (notice: ChangeNotice) => [...activityNoticeKeys(notice), ...attendanceNoticeKeys(notice)],
  links: [
    { web: '/activities/calendar', app: () => '/m/activity' },
    { web: '/activities', app: () => '/m/activity?tab=list' },
    { web: '/activities/today', app: () => '/m/activity?tab=today' },
    { web: '/activities/bulk', app: () => '/m/activity/import' },
  ],
  outbox: { ...activityOutbox, ...attendanceOutbox },
});
