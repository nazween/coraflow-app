/**
 * The shapes of the calendar module (wave B plan 3.8): the portal calendar of resort dates, kept by Human Resources.
 * `CalendarEntry` is what the list and the answer of a write give; the rest is what the screens hold.
 */

/** What the signed-in person may do with one entry. The server works it out; the app only hides what would be refused. */
export interface EntryCan {
  manage: boolean;
}

/**
 * One calendar entry. `starts_at` and `ends_at` are ISO texts with the resort's +05:00 offset, and `ends_at` is never before
 * `starts_at`. `description` and `location` are empty texts, not null, when nothing was written. `color` is `#RRGGBB`.
 * `created_by_name` and `status` are sent only to a person who manages the calendar. A negative `id` is an entry that was
 * added on this phone and has not reached the server yet.
 */
export interface CalendarEntry {
  id: number;
  title: string;
  description: string;
  location: string;
  starts_at: string;
  ends_at: string;
  color: string;
  can: EntryCan;
  created_by_name?: string | null;
  status?: string | null;
}

/** The values the entry form holds. The two moments are ISO texts with +05:00, or an empty text while none is chosen. */
export interface EntryFormValues {
  title: string;
  description: string;
  location: string;
  starts_at: string;
  ends_at: string;
  color: string;
}

/** The body of POST `/calendar`: the whole form. */
export type EntryBody = EntryFormValues;

/** The body of PATCH `/calendar/{id}`: only the fields the person changed, so another manager's change to the rest is kept. */
export type EntryPatch = Partial<EntryBody>;

/** True for an entry that was added on this phone and is still waiting to be sent: a temporary negative id, nothing to open or change yet. */
export function isWaiting(entry: Pick<CalendarEntry, 'id'>): boolean {
  return entry.id < 0;
}
