/**
 * What the event endpoints answer, checked with zod before a screen sees it (wave B plan 3.4).
 *
 * The answers are read tolerantly. An event the app cannot make sense of (no id, no name) is left out of a list instead of
 * failing the whole list; a status the app does not know becomes `closed` (which hides every action); a missing flag is "no";
 * the places left are worked out from the counts when the server leaves them out. A date that is not an ISO text becomes null,
 * and the screens then show a dash. A team with no name is called "Team <number>", as the website does.
 */
import { z } from 'zod';

import type { Person } from '@/features/workflow';

import {
  EVENT_STATUSES,
  type EventActivityEntry,
  type EventCan,
  type EventDetail,
  type EventItem,
  type EventMode,
  type EventStatus,
  type EventTeam,
  type EventTeamInfo,
  type IndividualParticipant,
  type Participants,
  type TeamJoinMode,
  type TeamMember,
} from './types';

const NO_CAN: EventCan = { join: false, leave: false, manage: false, broadcast: false, delete: false };

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);
/** A whole number that is never negative; anything else is 0. */
const count = z.coerce.number().int().min(0).catch(0);

const personSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  department: optionalText,
  position: optionalText,
  avatar_url: optionalText,
});

const canSchema = z
  .object({ join: flag, leave: flag, manage: flag, broadcast: flag, delete: flag })
  .catch(NO_CAN);

/** A status the app knows, or `closed`. */
export function normalizeStatus(value: unknown): EventStatus {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (EVENT_STATUSES as readonly string[]).includes(status) ? (status as EventStatus) : 'closed';
}

/** `team` only when the server says so; anything else is an individual event. */
export function normalizeMode(value: unknown): EventMode {
  return value === 'team' ? 'team' : 'individual';
}

/** `join_later` only when the server says so: an unknown mode lets nobody choose, which is the safe reading. */
function normalizeJoinMode(value: unknown): TeamJoinMode {
  return value === 'join_later' ? 'join_later' : 'prefill';
}

/** An ISO text, or null. The text itself is kept: the screens read it through the Maldives time helpers. */
const isoOrNull = z
  .string()
  .nullish()
  .transform((value) => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  });

const trimmedOrNull = z
  .string()
  .nullish()
  .transform((value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null));

const teamInfoSchema = z
  .object({
    count,
    players_per_team: count,
    join_mode: z.unknown().transform(normalizeJoinMode),
  })
  .nullable()
  .catch(null);

const eventSchema = z.object({
  id: z.coerce.number().int().positive(),
  name: z.string().trim().min(1),
  type: trimmedOrNull.catch(null),
  description: trimmedOrNull.catch(null),
  starts_at: isoOrNull,
  ends_at: isoOrNull,
  location: trimmedOrNull.catch(null),
  mode: z.unknown().transform(normalizeMode),
  max_participants: count,
  participants_count: count,
  seats_left: z.coerce.number().int().min(0).optional().catch(undefined),
  status: z.unknown().transform(normalizeStatus),
  visibility: z.string().catch('Private'),
  created_by: personSchema.nullable().catch(null),
  team: teamInfoSchema,
  joined: flag,
  my_team_id: z.coerce.number().int().positive().nullable().catch(null),
  can: canSchema,
  public_url: z.string().optional().catch(undefined),
});

type EventAnswer = z.infer<typeof eventSchema>;

function toEvent(answer: EventAnswer): EventItem {
  const seatsLeft = answer.seats_left ?? Math.max(0, answer.max_participants - answer.participants_count);
  const event: EventItem = {
    id: answer.id,
    name: answer.name,
    type: answer.type,
    description: answer.description,
    starts_at: answer.starts_at,
    ends_at: answer.ends_at,
    location: answer.location,
    mode: answer.mode,
    max_participants: answer.max_participants,
    participants_count: answer.participants_count,
    seats_left: seatsLeft,
    status: answer.status,
    visibility: answer.visibility,
    created_by: answer.created_by,
    team: answer.team as EventTeamInfo | null,
    joined: answer.joined,
    my_team_id: answer.my_team_id,
    can: answer.can,
  };
  if (answer.public_url !== undefined && answer.public_url !== '') event.public_url = answer.public_url;
  return event;
}

/** One event of a list, or null when it cannot be read. */
export function parseEvent(raw: unknown): EventItem | null {
  const parsed = eventSchema.safeParse(raw);
  return parsed.success ? toEvent(parsed.data) : null;
}

/** The events of a list answer. A row that cannot be read is left out; anything that is not a list is an empty list. */
export function parseEvents(raw: unknown): EventItem[] {
  if (!Array.isArray(raw)) return [];
  const events: EventItem[] = [];
  for (const row of raw) {
    const event = parseEvent(row);
    if (event) events.push(event);
  }
  return events;
}

// ---------------------------------------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------------------------------------

const memberSchema = z.object({
  person: personSchema,
  role: z.unknown().transform((value): TeamMember['role'] => (value === 'leader' ? 'leader' : 'member')),
});

const teamSchema = z.object({
  id: z.coerce.number().int().positive(),
  number: z.coerce.number().int().min(0).catch(0),
  name: text,
  leader: personSchema.nullable().catch(null),
  members: z.array(z.unknown()).catch([]),
  member_count: z.coerce.number().int().min(0).optional().catch(undefined),
  capacity: count,
  is_full: z.boolean().optional().catch(undefined),
});

/** A person the app can show: one with a staff ID (a person whose account is gone is sent as their staff ID). */
function personOf(parsed: z.infer<typeof personSchema>): Person | null {
  return parsed.staff_id.trim() === '' ? null : (parsed as Person);
}

function membersOf(raw: unknown[]): TeamMember[] {
  const members: TeamMember[] = [];
  for (const row of raw) {
    const parsed = memberSchema.safeParse(row);
    if (!parsed.success) continue;
    const person = personOf(parsed.data.person);
    if (person) members.push({ person, role: parsed.data.role });
  }
  return members;
}

/** One team, or null when it cannot be read. */
export function parseTeam(raw: unknown): EventTeam | null {
  const parsed = teamSchema.safeParse(raw);
  if (!parsed.success) return null;
  const team = parsed.data;
  const members = membersOf(team.members);
  const memberCount = team.member_count ?? members.length;
  return {
    id: team.id,
    number: team.number,
    name: team.name.trim() !== '' ? team.name.trim() : `Team ${team.number}`,
    leader: team.leader ? personOf(team.leader) : null,
    members,
    member_count: memberCount,
    capacity: team.capacity,
    is_full: team.is_full ?? (team.capacity > 0 && memberCount >= team.capacity),
  };
}

/** The teams of an answer. A team that cannot be read is left out; anything that is not a list is an empty list. */
export function parseTeams(raw: unknown): EventTeam[] {
  if (!Array.isArray(raw)) return [];
  const teams: EventTeam[] = [];
  for (const row of raw) {
    const team = parseTeam(row);
    if (team) teams.push(team);
  }
  return teams;
}

// ---------------------------------------------------------------------------------------------------------
// The detail and the participants
// ---------------------------------------------------------------------------------------------------------

const activitySchema = z.object({
  at: isoOrNull,
  at_label: optionalText,
  text,
});

function activityOf(raw: unknown): EventActivityEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list: EventActivityEntry[] = [];
  for (const row of raw) {
    const parsed = activitySchema.safeParse(row);
    if (parsed.success && parsed.data.text.trim() !== '') list.push(parsed.data);
  }
  return list;
}

/** One event with its teams, or null when the event itself cannot be read. */
export function parseEventDetail(raw: unknown): EventDetail | null {
  const event = parseEvent(raw);
  if (!event) return null;
  const body = raw as Record<string, unknown>;
  const detail: EventDetail = { ...event };
  // `teams` comes only with a team event, and `activity` only for the role Admin: a missing key stays missing.
  if (Array.isArray(body.teams)) detail.teams = parseTeams(body.teams);
  const activity = activityOf(body.activity);
  if (activity !== undefined) detail.activity = activity;
  return detail;
}

const participantSchema = z.object({
  person: personSchema,
  joined_at: isoOrNull,
});

function individualsOf(raw: unknown): IndividualParticipant[] {
  if (!Array.isArray(raw)) return [];
  const list: IndividualParticipant[] = [];
  for (const row of raw) {
    const parsed = participantSchema.safeParse(row);
    if (!parsed.success) continue;
    const person = personOf(parsed.data.person);
    if (person) list.push({ person, joined_at: parsed.data.joined_at });
  }
  return list;
}

/** The answer of GET /events/{id}/participants. A person with no staff ID is left out. */
export function parseParticipants(raw: unknown): Participants {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  if (body.mode === 'team') {
    const teams = parseTeams(body.teams);
    const counted = teams.reduce((sum, team) => sum + team.members.length, 0);
    const total = z.coerce.number().int().min(0).catch(counted).parse(body.total);
    return { mode: 'team', teams, total };
  }
  const participants = individualsOf(body.participants);
  const total = z.coerce.number().int().min(0).catch(participants.length).parse(body.total);
  return { mode: 'individual', participants, total };
}
