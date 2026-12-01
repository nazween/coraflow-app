/**
 * The types of the event module (wave B plan 3.4). The field names are the API's own (snake_case), so an event read from the
 * server, an event written to the cache and a body sent to the server all use one spelling.
 *
 * Part 1 (this task) reads events and joins and leaves them, alone or through a team. Part 2 (manage, edit, broadcast) reads the
 * same shapes, so the lists it adds fit the cache helpers here.
 *
 * The type of one event is called `EventItem`, not `Event`, so that it never hides the global `Event` of the DOM typings.
 */
import type { Person } from '@/features/workflow';

/** The lists an event can be asked for. Everybody may ask for `upcoming` and `history`; `manage` needs `event.create` (part 2). */
export const EVENT_SCOPES = ['upcoming', 'history', 'manage'] as const;
export type EventScope = (typeof EVENT_SCOPES)[number];

/** One event is for individuals (each person joins) or for teams (each person joins one team). */
export type EventMode = 'individual' | 'team';

/** The stored status in lower case. A status a newer server adds is read as `closed`, which hides every action. */
export const EVENT_STATUSES = ['open', 'closed'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/**
 * How the teams of a team event are filled: `prefill` means HR filled them in when the event was made and nobody can choose;
 * `join_later` means each person chooses a team.
 */
export type TeamJoinMode = 'prefill' | 'join_later';

export interface EventTeamInfo {
  /** How many teams the event has. */
  count: number;
  /** How many people one team holds. */
  players_per_team: number;
  join_mode: TeamJoinMode;
}

/** What the signed-in person may do with this event. The server works it out; the app only hides the buttons it would refuse. */
export type EventCan = {
  /** For an individual event: a place can be taken. For a team event: a team can be chosen now. */
  join: boolean;
  /** On the event and not the leader of a team. */
  leave: boolean;
  manage: boolean;
  broadcast: boolean;
  delete: boolean;
};

export interface EventItem {
  id: number;
  name: string;
  /** What kind of event it is ("Tournament", "Party"), or null. */
  type: string | null;
  description: string | null;
  /** ISO 8601 with +05:00, or null when the stored date cannot be read. */
  starts_at: string | null;
  /** ISO 8601 with +05:00, or null when the event has no end. */
  ends_at: string | null;
  location: string | null;
  mode: EventMode;
  max_participants: number;
  participants_count: number;
  /** Never below zero. */
  seats_left: number;
  status: EventStatus;
  /** `Private` or `Public`. */
  visibility: string;
  created_by: Person | null;
  /** Present for a team event, null for an individual one. */
  team: EventTeamInfo | null;
  /** The signed-in person is on the event (in a team, for a team event). */
  joined: boolean;
  /** The team the signed-in person is in, or null. */
  my_team_id: number | null;
  can: EventCan;
  /** The website's public registration link. Sent only to a manager of the event. */
  public_url?: string;
}

/** One person of a team: the leader, or a member. */
export interface TeamMember {
  person: Person;
  role: 'leader' | 'member';
}

export interface EventTeam {
  id: number;
  number: number;
  /** The stored name, or "Team <number>" when it has none. */
  name: string;
  leader: Person | null;
  /** Everybody on the team, the leader first. */
  members: TeamMember[];
  /** Counts the leader too. */
  member_count: number;
  /** How many people the team holds. */
  capacity: number;
  is_full: boolean;
}

/** One line of the event's activity trail. Sent only to the role Admin. */
export interface EventActivityEntry {
  /** ISO 8601. */
  at: string | null;
  /** The server's own words for the time ("Sat 21 Nov, 10:12"), when it sends them. */
  at_label: string | null;
  text: string;
}

export interface EventDetail extends EventItem {
  /** Present only for a team event. */
  teams?: EventTeam[];
  /** Present only when the server sent it (the role Admin): a missing key means "show no section". */
  activity?: EventActivityEntry[];
}

/** One person on an individual event, with the moment they joined. */
export interface IndividualParticipant {
  person: Person;
  /** ISO 8601, or null when the server holds none. */
  joined_at: string | null;
}

/** GET /events/{id}/participants. An individual event lists people; a team event lists teams with their members. */
export type Participants =
  | { mode: 'individual'; participants: IndividualParticipant[]; total: number }
  | { mode: 'team'; teams: EventTeam[]; total: number };

/** What the outbox is still to send for an event. */
export type PendingChange = 'join' | 'leave' | 'team_join';
