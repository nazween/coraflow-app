/**
 * The shapes of the activity module (wave B plan 3.5). `Activity` is what every list, the detail and the answer of a write
 * give; the rest is what the screens hold.
 */
import type { Person } from '@/features/workflow';

/** What the signed-in person may do with one activity. The server works it out; the app only hides what would be refused. */
export interface ActivityCan {
  manage: boolean;
  mark_attendance: boolean;
}

/**
 * One activity. `start_at` and `end_at` are ISO texts with the resort's +05:00 offset. An all-day activity runs from the start
 * of its first day to 23:59:59 of its last day, so its last day is the date of `end_at`. A timed activity may have no end.
 * `participants_count` is on the detail only.
 */
export interface Activity {
  id: number;
  title: string;
  description: string | null;
  location: string | null;
  is_all_day: boolean;
  start_at: string;
  end_at: string | null;
  track_attendance: boolean;
  created_by: Person | null;
  participants_count?: number;
  can: ActivityCan;
}

/** The three tabs of the activities screen. */
export const ACTIVITY_TABS = ['calendar', 'list', 'today'] as const;
export type ActivityTab = (typeof ACTIVITY_TABS)[number];

/** The two lists of the List tab. */
export type ActivityScope = 'upcoming' | 'past';

/** The values the activity form holds. Times are `HH:MM` or an empty text; the day is `YYYY-MM-DD`. */
export interface ActivityFormValues {
  title: string;
  date: string;
  is_all_day: boolean;
  start_time: string;
  end_time: string;
  location: string;
  description: string;
  track_attendance: boolean;
}

/** The body of POST and PATCH `/activities`: the whole form, with empty texts left out. */
export interface ActivityBody {
  title: string;
  date: string;
  is_all_day: boolean;
  start_time?: string;
  end_time?: string;
  location?: string;
  description?: string;
  track_attendance: boolean;
}

/** The body of POST `/activities/{id}/move`. For an all-day activity `end` is the LAST day, inclusive. */
export interface MoveBody {
  start: string;
  end?: string;
  all_day: boolean;
}

/** True for the row of a create that is still waiting to be sent: it has a temporary negative id, no detail, and cannot be changed yet. */
export function isWaiting(activity: Pick<Activity, 'id'>): boolean {
  return activity.id < 0;
}
