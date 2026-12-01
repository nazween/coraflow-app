/**
 * Parsed boards and rows for the pure tests, built from the stand-in's rows. Tests only.
 */
import { parseBoard, type MinibarBoard, type MinibarEntry, type MinibarEvent } from '../schemas';
import {
  HOUSEKEEPING_ADMIN,
  OTHER_ATTENDANT,
  boardOut,
  createPortal,
  type MinibarPortal,
  type RawEntry,
  type RawEvent,
  type RawPerson,
  type RawProgress,
} from './portal';

export { TEST_DATE } from './portal';

/** A moment on the service day, at the resort's offset. */
export const AT = '2026-11-25T09:12:00+05:00';

interface Rows {
  saved?: Record<string, RawEntry>;
  latest_events?: Record<string, Omit<RawEvent, 'at'> & { at: string | null }>;
  progress?: Record<string, RawProgress>;
}

/** A stand-in whose two other made-up people are known, holding the rows a test names. */
export function portalOf(rows: Rows = {}): MinibarPortal {
  const portal = createPortal();
  portal.people[OTHER_ATTENDANT.id] = { ...OTHER_ATTENDANT };
  portal.people[HOUSEKEEPING_ADMIN.id] = { ...HOUSEKEEPING_ADMIN };
  portal.saved = { ...(rows.saved ?? {}) };
  portal.latest_events = Object.fromEntries(Object.entries(rows.latest_events ?? {}).map(([card, event]) => [card, { ...event, at: event.at ?? AT }]));
  portal.progress = { ...(rows.progress ?? {}) };
  return portal;
}

/** The board the app reads from those rows. */
export function boardOf(rows: Rows = {}): MinibarBoard {
  return parseBoard(boardOut(portalOf(rows)));
}

/** One saved row as the app reads it on card 101. */
export function entryOf(raw: RawEntry): MinibarEntry {
  const entry = boardOf({ saved: { 101: raw } }).saved[101];
  if (!entry) throw new Error('The row could not be read.');
  return entry;
}

/** One button event as the app reads it on card 101. `by` is the other attendant unless said otherwise. */
export function eventOf(event: Partial<RawEvent>, by: RawPerson = OTHER_ATTENDANT): MinibarEvent {
  const stored = boardOf({ latest_events: { 101: { id: 3, type: 'step', item_key: null, quantity: null, outcome: null, at: AT, by, ...event } } }).latest_events[101];
  if (!stored) throw new Error('The event could not be read.');
  return stored;
}
