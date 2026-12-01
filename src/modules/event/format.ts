/**
 * What an event says in words and numbers: the times in Maldives time, the places, and why a person cannot join. Pure
 * functions, so the cards, the detail, the teams and the tests all say the same thing.
 *
 * The server sends every moment as an ISO 8601 text with +05:00 (or null when the stored date cannot be read). They are read
 * through the Maldives time helpers, so the answer is the same whatever zone the phone is set to.
 */
import {
  MONTHS_SHORT,
  compareMoments,
  formatDateTime,
  formatDay,
  formatRange,
  formatTime,
  nowMvt,
  toMvt,
  type MvtInput,
} from '@/features/datetime';
import type { Person } from '@/features/workflow';

import type { EventItem, EventTeam, Participants } from './types';

/** What the screens show where a time is missing. */
export const NO_TIME = '–';

export interface EventMoment {
  /** The clock time, "09:00". */
  time: string;
  /** The day, "Sun 22 Nov". */
  day: string;
}

/** A moment as the time and the day, or null when the server sent none or it cannot be read. */
export function momentOf(iso: string | null | undefined): EventMoment | null {
  const parts = toMvt(iso);
  if (!parts) return null;
  return { time: formatTime(parts), day: formatDay(parts) };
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

/** "Sun 22 Nov, 14:05 to 16:00" for a card: the start and the end as one line. An event with no readable start says so. */
export function whenLine(event: Pick<EventItem, 'starts_at' | 'ends_at'>): string {
  const line = formatRange(event.starts_at, event.ends_at);
  return line === '' ? 'Date to be confirmed' : line;
}

/** "Sun 22 Nov 2026, 14:05", or a dash when the date is unknown. For the facts of the detail. */
export function dateTimeLine(iso: string | null | undefined): string {
  const line = formatDateTime(iso);
  return line === '' ? NO_TIME : line;
}

/** "12 of 20 places taken". */
export function seatsTaken(event: Pick<EventItem, 'participants_count' | 'max_participants'>): string {
  return `${event.participants_count} of ${event.max_participants} places taken`;
}

/** "8 places left", "1 place left", "No places left". */
export function seatsLeftText(event: Pick<EventItem, 'seats_left'>): string {
  if (event.seats_left <= 0) return 'No places left';
  return event.seats_left === 1 ? '1 place left' : `${event.seats_left} places left`;
}

/** How full the event is, from 0 to 1. An event with no limit shows an empty bar. */
export function seatsFraction(event: Pick<EventItem, 'participants_count' | 'max_participants'>): number {
  if (event.max_participants <= 0) return 0;
  return Math.min(1, Math.max(0, event.participants_count / event.max_participants));
}

/** No place is left. */
export function isFull(event: Pick<EventItem, 'seats_left'>): boolean {
  return event.seats_left <= 0;
}

/**
 * The event is over: its end has passed, or its start when it has no end (the website's rule, and the server's, for the
 * history list). An end exactly now has not passed. An event with no readable date is not over.
 */
export function isOver(event: Pick<EventItem, 'starts_at' | 'ends_at'>, now: MvtInput = nowMvt()): boolean {
  const cutoff = toMvt(event.ends_at) ?? toMvt(event.starts_at);
  return cutoff !== null && compareMoments(cutoff, now) < 0;
}

/** Why an event cannot be joined, in the order the person would read it. `null` when nothing stops it. */
export type Blocker = 'ended' | 'closed' | 'teams_final' | 'full';

export function blockerOf(
  event: Pick<EventItem, 'status' | 'starts_at' | 'ends_at' | 'seats_left' | 'mode' | 'team'>,
  now: MvtInput = nowMvt(),
): Blocker | null {
  if (isOver(event, now)) return 'ended';
  if (event.status !== 'open') return 'closed';
  if (event.mode === 'team' && event.team?.join_mode !== 'join_later') return 'teams_final';
  if (isFull(event)) return 'full';
  return null;
}

/** The sentence for a blocker; the refusals of the server say the same things in their own words. */
export const BLOCKER_SENTENCE: Record<Blocker, string> = {
  ended: 'This event has ended.',
  closed: 'This event is closed.',
  teams_final: 'The teams for this event are final.',
  full: 'This event is full.',
};

/** Said on the detail instead of Leave to the leader of a team. */
export const LEADER_LINE = 'Team leaders cannot leave their team.';

/**
 * The sentence for a refusal of the server to a join, a leave or a team join, by its `reason`; `null` for a reason the app has
 * no words for (the server's own sentence is then shown).
 */
export function refusalSentence(reason: string | null | undefined): string | null {
  switch (reason) {
    case 'full':
      return BLOCKER_SENTENCE.full;
    case 'ended':
      return BLOCKER_SENTENCE.ended;
    case 'closed':
      return BLOCKER_SENTENCE.closed;
    case 'teams_final':
      return BLOCKER_SENTENCE.teams_final;
    case 'team_full':
      return 'That team is full.';
    case 'team_event':
      return 'This is a team event. Choose a team to join.';
    case 'not_team_event':
      return 'This event has no teams.';
    case 'not_joined':
      return "You aren't on this event.";
    case 'leader_cannot_leave':
      return LEADER_LINE;
    default:
      return null;
  }
}

/** "Sat 21 Nov, 10:12" for a line of the activity trail: the server's own label when it sends one. */
export function activityWhen(entry: { at: string | null; at_label: string | null }): string {
  if (entry.at_label && entry.at_label.trim() !== '') return entry.at_label.trim();
  const when = momentOf(entry.at);
  return when ? `${when.day}, ${when.time}` : '';
}

/** "Joined Sat 21 Nov, 10:12" for a row of the participants list; "" when the server holds no time. */
export function joinedWhen(iso: string | null | undefined): string {
  const when = momentOf(iso);
  return when ? `${when.day}, ${when.time}` : '';
}

/** "3 of 5": how many of a team's places are taken. */
export function memberBarText(team: Pick<EventTeam, 'member_count' | 'capacity'>): string {
  return `${team.member_count} of ${team.capacity}`;
}

/** How full a team is, from 0 to 1. */
export function teamFraction(team: Pick<EventTeam, 'member_count' | 'capacity'>): number {
  if (team.capacity <= 0) return 0;
  return Math.min(1, Math.max(0, team.member_count / team.capacity));
}

/** The team the person is in, or undefined. */
export function myTeamOf(teams: readonly EventTeam[] | undefined, teamId: number | null): EventTeam | undefined {
  return teamId === null ? undefined : teams?.find((team) => team.id === teamId);
}

/** "1 person", "12 people". */
export function peopleCount(total: number): string {
  return total === 1 ? '1 person' : `${total} people`;
}

/** Everybody of a participants answer as one flat list, in the order the server sent them (teams in team order). */
export function flattenParticipants(participants: Participants | undefined): Person[] {
  if (!participants) return [];
  if (participants.mode === 'individual') return participants.participants.map((entry) => entry.person);
  return participants.teams.flatMap((team) => team.members.map((member) => member.person));
}

/** The event's details as one spoken line, for a card: "Beach football, Tournament, Sun 22 Nov, 14:05 to 16:00, Main pitch, 12 of 20 places taken". */
export function spokenSummary(event: EventItem): string {
  return [event.name, event.type, whenLine(event), event.location, seatsTaken(event)].filter((part) => part && part !== '').join(', ');
}
