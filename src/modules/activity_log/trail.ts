/**
 * The rules of the trail screen that do not need React: which subjects exist, how a route's parts are checked, and in what
 * order the entries are shown.
 */
import type { TrailEntry } from './schemas';

/** The things that have a trail (the API's `subject_type`). */
export const TRAIL_TYPES = ['trip', 'event', 'attendance_sheet'] as const;
export type TrailType = (typeof TRAIL_TYPES)[number];

/** The server sends at most this many entries, newest first. */
export const TRAIL_LIMIT = 300;

export function isTrailType(value: unknown): value is TrailType {
  return typeof value === 'string' && (TRAIL_TYPES as readonly string[]).includes(value);
}

/** The subject's own number as the server accepts it: digits, no leading zero, at most 18 of them. */
export function isSubjectId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9][0-9]{0,17}$/.test(value);
}

/** The words for a subject: "Trip", "Event", "Attendance sheet". */
export function trailTypeLabel(type: TrailType): string {
  switch (type) {
    case 'trip':
      return 'Trip';
    case 'event':
      return 'Event';
    case 'attendance_sheet':
      return 'Attendance sheet';
  }
}

export interface TrailSubject {
  type: TrailType;
  id: string;
}

/** The subject a route names, or null when the type is not one of the three or the id is not a plain number. */
export function trailSubject(type: unknown, id: unknown): TrailSubject | null {
  return isTrailType(type) && isSubjectId(id) ? { type, id } : null;
}

function momentOf(entry: TrailEntry): number | null {
  if (entry.at === null) return null;
  const time = Date.parse(entry.at);
  return Number.isNaN(time) ? null : time;
}

/**
 * The entries newest first. `at` is the only thing used for the order. An entry without a usable `at` keeps its own place
 * in the server's list; the dated entries are sorted into the other places, newest first, and equal moments keep the
 * server's order. With no dated entry at all the list is returned as it came.
 */
export function orderTrail(entries: readonly TrailEntry[]): TrailEntry[] {
  const dated = entries
    .map((entry, index) => ({ entry, index, time: momentOf(entry) }))
    .filter((item): item is { entry: TrailEntry; index: number; time: number } => item.time !== null)
    .sort((a, b) => b.time - a.time || a.index - b.index)
    .map((item) => item.entry);
  let next = 0;
  return entries.map((entry) => (momentOf(entry) === null ? entry : dated[next++]));
}
