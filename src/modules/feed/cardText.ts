/**
 * The words and numbers of the designed cards (X-APP-06): the guest-mentions leaderboard and the trip, event and activity
 * card. Plain functions with no React, so each is tested on its own and a screen reader's sentence is the same one the
 * test reads.
 *
 * Dates and times come from the server's own fields: `starts_at` is ISO 8601 with the Maldives offset and `starts_time` is
 * "HH:MM" or null (null means the entry has a date only). Nothing here guesses a time from a label.
 */
import { formatDate } from '@/lib/format';

import type { FeedItem, FeedLeaderboardEntry, FeedMentionsDetails, FeedPerson, FeedPlanDetails } from './types';

// ---------------------------------------------------------------------------------------------------------
// The leaderboard
// ---------------------------------------------------------------------------------------------------------

/** How many rows show before "Show all". The website's own number. */
export const TOP_COUNT = 10;

/** The words of the toggle at the end of the list. */
export const SHOW_TOP_LABEL = `Show top ${TOP_COUNT}`;

/** "Show all 18". */
export function showAllLabel(total: number): string {
  return `Show all ${total}`;
}

/** The website writes the period with a hyphen ("21 Oct - 20 Nov 2026"); the card sets it with an en dash. */
export function dashed(text: string): string {
  return text.replace(/\s+-\s+/g, ' – ');
}

/** The period under the title, or null when the server sent none. */
export function periodText(details: Pick<FeedMentionsDetails, 'period_label'>): string | null {
  return details.period_label === null ? null : dashed(details.period_label.trim());
}

/** "1 mention", "11 mentions". */
export function mentionsText(count: number): string {
  return count === 1 ? '1 mention' : `${count} mentions`;
}

/** "1 person", "18 people". */
export function peopleText(count: number): string {
  return count === 1 ? '1 person' : `${count} people`;
}

/** The rows that show: the top ten, or all of them. */
export function visibleRows(rows: readonly FeedLeaderboardEntry[], expanded: boolean): FeedLeaderboardEntry[] {
  return expanded ? [...rows] : rows.slice(0, TOP_COUNT);
}

/** How much of the leader's bar a row gets: its count against the leader's count, from 0 to 1. */
export function barFraction(count: number, leaderCount: number): number {
  if (!Number.isFinite(count) || !Number.isFinite(leaderCount) || leaderCount <= 0 || count <= 0) return 0;
  return Math.min(1, count / leaderCount);
}

/** The bar of the leader is full strength and each place below it is a little paler, down to this. */
export const BAR_FADE_FLOOR = 0.4;

/** The strength of the bar of row `index` (from 0) in a list of `total` rows: 1 for the leader, fading down to the floor. */
export function barOpacity(index: number, total: number): number {
  if (total <= 1 || index <= 0) return 1;
  const share = Math.min(1, index / (total - 1));
  return Math.round((1 - share * (1 - BAR_FADE_FLOOR)) * 1000) / 1000;
}

/** The largest count of the list: the bar of every row is measured against it. */
export function leaderCount(rows: readonly FeedLeaderboardEntry[]): number {
  return rows.reduce((most, row) => Math.max(most, row.count), 0);
}

/** The medal of a place: the first three have one. */
export type Medal = 'gold' | 'silver' | 'bronze';

export function medalOf(rank: number): Medal | null {
  return rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : null;
}

/** The place in words, for a screen reader: "Rank 1, <name>, <department>, 11 mentions". */
export function rowLabel(row: FeedLeaderboardEntry): string {
  const parts = [`Rank ${row.rank}`, row.name];
  if (row.department !== null) parts.push(row.department);
  parts.push(mentionsText(row.count));
  return parts.join(', ');
}

/** What the header says as one sentence: the title, the period and the totals. */
export function mentionsHeaderLabel(details: FeedMentionsDetails, title: string | null = null): string {
  const period = periodText(details);
  return ['Guest mentions', title, period, `${mentionsText(details.total)} from ${peopleText(details.employees)}`].filter(Boolean).join(', ');
}

// ---------------------------------------------------------------------------------------------------------
// Trips, events and activities
// ---------------------------------------------------------------------------------------------------------

export type PlanKind = 'trip' | 'event' | 'activity';

/** "08:00 - 17:00" is set with an en dash, and the website's "All Day" is a sentence. */
export function hoursText(label: string): string {
  const text = dashed(label.trim());
  return text.toLowerCase() === 'all day' ? 'All day' : text;
}

/** The day and the month of an ISO moment in Maldives time, or null when it is not one. `day` is "3", `month` is "Dec". */
export function dateParts(iso: string | null): { day: string; month: string; spoken: string } | null {
  if (iso === null) return null;
  const short = formatDate(iso, { year: 'never' });
  if (short === '') return null;
  const [day, month] = short.split(' ');
  if (!day || !month) return null;
  return { day, month, spoken: formatDate(iso, { year: 'never', weekday: true }) };
}

/** True when two ISO moments fall on the same Maldives day. */
function sameDay(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return true;
  return formatDate(a, { year: 'never' }) === formatDate(b, { year: 'never' });
}

/**
 * When it happens, as one line, or null when the card has nothing to say beyond the date tile:
 *  - an activity: its hours as the website writes them ("08:00 – 17:00", "All day");
 *  - a trip: "Departs 08:30 · Returns 17:05", the return with its day when that is another day;
 *  - an event: "08:30" or "08:30 – 17:05".
 * A date the server could not read (no ISO value) but could label is shown by its label.
 */
export function whenText(details: FeedPlanDetails, kind: PlanKind): string | null {
  if (kind === 'activity') {
    if (details.all_day) return 'All day';
    if (details.time_label !== null) return hoursText(details.time_label);
    if (details.starts_time !== null) return details.ends_time !== null ? `${details.starts_time} – ${details.ends_time}` : details.starts_time;
    return null;
  }

  if (details.starts_at === null && details.starts_label !== null) return dashed(details.starts_label);

  // The end is named with its day only when it is not the day the card starts.
  const endParts = details.ends_at !== null && !sameDay(details.starts_at, details.ends_at) ? dateParts(details.ends_at) : null;
  const endMoment = [endParts !== null ? `${endParts.day} ${endParts.month}` : null, details.ends_time].filter(Boolean).join(', ');

  if (kind === 'trip') {
    const departs = details.starts_time !== null ? `Departs ${details.starts_time}` : null;
    const returns = endMoment !== '' ? `Returns ${endMoment}` : null;
    const line = [departs, returns].filter(Boolean).join(' · ');
    return line === '' ? null : line;
  }

  // An event.
  if (details.starts_time === null) return null;
  return endMoment !== '' ? `${details.starts_time} – ${endMoment}` : details.starts_time;
}

/** The department a trip is for: "For Front Office". Null for everybody. */
export function forText(details: Pick<FeedPlanDetails, 'department'>): string | null {
  return details.department === null ? null : `For ${details.department}`;
}

/** What the title of a plan card is: the entry's own name, the item's title, or what the card is. */
export function planTitle(item: Pick<FeedItem, 'title'>, details: Pick<FeedPlanDetails, 'name'>, fallback: string): string {
  return details.name ?? item.title ?? fallback;
}

/** The numbers behind the seats line. */
export interface Seats {
  joined: number;
  /** Null when the trip or event has no limit. */
  capacity: number | null;
  left: number | null;
}

/**
 * The seats of a card. The details are the website's own numbers ("3 / 10 joined"), and a capacity of null there means there is no
 * limit; the entry's own join block is used only when the details carry no count at all. Null when nothing is known.
 */
export function seatsOf(item: Pick<FeedItem, 'join'>, details: Pick<FeedPlanDetails, 'capacity' | 'joined' | 'seats_left'>): Seats | null {
  let joined: number;
  let capacity: number | null;
  if (details.joined !== null) {
    joined = details.joined;
    capacity = details.capacity;
  } else if (item.join !== null) {
    joined = item.join.current;
    capacity = item.join.max > 0 ? item.join.max : null;
  } else {
    return null;
  }
  const left = capacity === null ? null : (details.seats_left ?? Math.max(0, capacity - joined));
  return { joined, capacity, left };
}

/** "12 of 20 places", or "12 going" without a limit. Null with nobody going and no limit. */
export function seatsText(seats: Seats): string | null {
  if (seats.capacity !== null) return `${seats.joined} of ${seats.capacity} places`;
  return seats.joined > 0 ? `${seats.joined} going` : null;
}

/** "8 left", "Full". Null without a limit. */
export function seatsLeftText(seats: Seats): string | null {
  if (seats.left === null) return null;
  return seats.left === 0 ? 'Full' : `${seats.left} left`;
}

/** How full the bar is, from 0 to 1. */
export function seatsFraction(seats: Seats): number {
  if (seats.capacity === null || seats.capacity <= 0) return 0;
  return Math.min(1, Math.max(0, seats.joined / seats.capacity));
}

/** How many faces the stack shows before "+N". */
export const STACK_LIMIT = 5;

/** The faces of the stack and the number behind "+N". */
export function stackOf(participants: readonly FeedPerson[], joined: number | null): { shown: FeedPerson[]; extra: number } {
  const shown = participants.slice(0, STACK_LIMIT);
  const total = Math.max(participants.length, joined ?? 0);
  return { shown, extra: shown.length === 0 ? 0 : Math.max(0, total - shown.length) };
}

/** "Test One, Test Two and 3 more": who is going, for a screen reader. */
export function stackLabel(shown: readonly FeedPerson[], extra: number): string {
  const names = shown.map((person) => person.name);
  if (names.length === 0) return '';
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return extra > 0 ? `Going: ${names.join(', ')} and ${extra} more` : `Going: ${list}`;
}
