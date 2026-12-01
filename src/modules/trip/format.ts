/**
 * What a trip says in words and numbers: the times in Maldives time, the length of the trip, the seats, and why a person cannot
 * join. Pure functions, so the cards, the detail and the tests all say the same thing.
 *
 * The server sends every moment as an ISO 8601 text with +05:00 (or null when the stored date cannot be read). They are read
 * through the Maldives time helpers, so the answer is the same whatever zone the phone is set to.
 */
import {
  MONTHS_SHORT,
  compareMoments,
  durationLabel,
  formatDay,
  formatTime,
  nowMvt,
  toMvt,
  type MvtInput,
} from '@/features/datetime';

import type { Trip } from './types';

/** What the screens show where a time is missing. */
export const NO_TIME = '–';

export interface TripMoment {
  /** The clock time, "09:00". */
  time: string;
  /** The day, "Sun 22 Nov". The same two fields as the workflow kit's `OutBackTime`. */
  date: string;
}

/** A moment as the time and the day, or null when the server sent none or it cannot be read. */
export function momentOf(iso: string | null | undefined): TripMoment | null {
  const parts = toMvt(iso);
  if (!parts) return null;
  return { time: formatTime(parts), date: formatDay(parts) };
}

export interface DateBlock {
  /** The day of the month, "22". */
  day: string;
  /** The month, "NOV". */
  month: string;
}

/** The big date on the left of a card: the day of the month and the month, in Maldives time. Null when the date is unknown. */
export function dateBlockOf(iso: string | null | undefined): DateBlock | null {
  const parts = toMvt(iso);
  if (!parts) return null;
  return { day: String(parts.d), month: MONTHS_SHORT[parts.m - 1].toUpperCase() };
}

/** "Leaves Sun 22 Nov, 09:00" for a card. A trip with no readable departure says "Date to be confirmed". */
export function leavesLine(trip: Pick<Trip, 'departure_at'>): string {
  const when = momentOf(trip.departure_at);
  return when ? `Leaves ${when.date}, ${when.time}` : 'Date to be confirmed';
}

/** "Back 18:00" on the day of departure, "Back Mon 23 Nov, 18:00" on another day, "" when the return is unknown. */
export function returnsLine(trip: Pick<Trip, 'departure_at' | 'return_at'>): string {
  const back = momentOf(trip.return_at);
  if (!back) return '';
  const out = momentOf(trip.departure_at);
  return out && out.date === back.date ? `Back ${back.time}` : `Back ${back.date}, ${back.time}`;
}

/** The length of the trip: "9 h", "1 day 4 h". "" when either end is unknown or the return is before the departure. */
export function tripDuration(trip: Pick<Trip, 'departure_at' | 'return_at'>): string {
  return durationLabel(trip.departure_at, trip.return_at);
}

/** "12 of 20 places taken". */
export function seatsTaken(trip: Pick<Trip, 'participants_count' | 'max_participants'>): string {
  return `${trip.participants_count} of ${trip.max_participants} places taken`;
}

/** "8 places left", "1 place left", "No places left". */
export function seatsLeftText(trip: Pick<Trip, 'seats_left'>): string {
  if (trip.seats_left <= 0) return 'No places left';
  return trip.seats_left === 1 ? '1 place left' : `${trip.seats_left} places left`;
}

/** How full the trip is, from 0 to 1. A trip with no limit shows an empty bar. */
export function seatsFraction(trip: Pick<Trip, 'participants_count' | 'max_participants'>): number {
  if (trip.max_participants <= 0) return 0;
  return Math.min(1, Math.max(0, trip.participants_count / trip.max_participants));
}

/** No place is left. */
export function isFull(trip: Pick<Trip, 'seats_left'>): boolean {
  return trip.seats_left <= 0;
}

/** The departure time has passed (the website's rule for "has left"), or security marked the trip as departed. */
export function hasLeft(trip: Pick<Trip, 'departed' | 'departure_at'>, now: MvtInput = nowMvt()): boolean {
  if (trip.departed) return true;
  const out = toMvt(trip.departure_at);
  return out !== null && compareMoments(out, now) <= 0;
}

/**
 * The trip is over: security marked it as back, or its return time has passed (Maldives time). A trip with no readable return
 * time is over only when it is marked as back.
 */
export function isOver(trip: Pick<Trip, 'returned' | 'return_at'>, now: MvtInput = nowMvt()): boolean {
  if (trip.returned) return true;
  const back = toMvt(trip.return_at);
  return back !== null && compareMoments(back, now) <= 0;
}

/** Where a trip stands in time: not left yet, under way (left and not back), or finished. */
export type TripPhase = 'upcoming' | 'under_way' | 'finished';

export function phaseOf(trip: Pick<Trip, 'departed' | 'departure_at' | 'returned' | 'return_at'>, now: MvtInput = nowMvt()): TripPhase {
  if (isOver(trip, now)) return 'finished';
  return hasLeft(trip, now) ? 'under_way' : 'upcoming';
}

/** Why a trip cannot be joined, in the order the server decides: closed, left, full. `null` when nothing stops it. */
export type Blocker = 'cancelled' | 'closed' | 'departed' | 'full';

export function blockerOf(trip: Pick<Trip, 'status' | 'departed' | 'departure_at' | 'seats_left'>, now: MvtInput = nowMvt()): Blocker | null {
  if (trip.status === 'cancelled') return 'cancelled';
  if (trip.status !== 'open') return 'closed';
  if (hasLeft(trip, now)) return 'departed';
  if (isFull(trip)) return 'full';
  return null;
}

/** The sentence for a blocker; the refusals of the server use the same words. */
export const BLOCKER_SENTENCE: Record<Blocker, string> = {
  cancelled: 'This trip was cancelled.',
  closed: 'This trip is closed.',
  departed: 'This trip has already left.',
  full: 'This trip is full.',
};

/**
 * The sentence for a refusal of the server to a join or a leave, by its `reason`; `null` for a reason the app has no words for
 * (the server's own sentence is then shown).
 */
export function refusalSentence(reason: string | null | undefined): string | null {
  switch (reason) {
    case 'full':
      return BLOCKER_SENTENCE.full;
    case 'departed':
      return BLOCKER_SENTENCE.departed;
    case 'closed':
      return BLOCKER_SENTENCE.closed;
    case 'not_joined':
      return "You aren't on this trip.";
    default:
      return null;
  }
}

/** "Sat 21 Nov, 10:12" for a line of the activity trail: the server's own label when it sends one. */
export function activityWhen(entry: { at: string | null; at_label: string | null }): string {
  if (entry.at_label && entry.at_label.trim() !== '') return entry.at_label.trim();
  const when = momentOf(entry.at);
  return when ? `${when.date}, ${when.time}` : '';
}

/** The trip's details as one spoken line, for a card: "Sandbank picnic, Leaves Sun 22 Nov, 09:00, Back 17:00, Dhigurah, 12 of 20 places taken". */
export function spokenSummary(trip: Trip): string {
  return [trip.name, leavesLine(trip), returnsLine(trip), trip.location, seatsTaken(trip)].filter((part) => part && part !== '').join(', ');
}
