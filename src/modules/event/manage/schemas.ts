/**
 * The event form's rules, the bodies it makes, and what the manage endpoints answer (wave B plan 3.4, EVT-09 to EVT-14).
 *
 *  - `makeEventFormSchema` is the rule of the form (zod, for react-hook-form). The same sentences are what the server would say.
 *  - `buildCreateBody` and `buildUpdateBody` turn the form's values into the bodies of POST /events and PATCH /events/{id}. A
 *    change sends only the fields that are different from what the form started with, so another manager's change to a field
 *    this person did not touch is never put back.
 *  - `parseStaff` and `parseBroadcastResult` read the answers tolerantly: a person with no staff ID is left out, a count that is
 *    missing is 0.
 */
import { z } from 'zod';

import { compareMoments, parseIso } from '@/features/datetime';
import type { Person } from '@/features/workflow';

import type { EventItem, TeamJoinMode } from '../types';
import {
  DEFAULT_PLAYERS,
  DEFAULT_TEAM_COUNT,
  PLAYERS_MAX,
  PLAYERS_MIN,
  TEAM_COUNT_MAX,
  TEAM_COUNT_MIN,
  emptyTeam,
  teamIssues,
  totalPlaces,
} from './teamPlan';
import {
  VISIBILITIES,
  type BroadcastResult,
  type CreateEventBody,
  type EventFormValues,
  type TeamBody,
  type UpdateEventBody,
  type Visibility,
} from './types';

export const NAME_MAX = 255;
export const TYPE_MAX = 255;
export const DESCRIPTION_MAX = 5000;
export const LOCATION_MAX = 255;
/** The most places the server takes. */
export const PLACES_MAX = 100000;

export const MESSAGE_NAME_REQUIRED = 'Enter a name for the event.';
export const MESSAGE_NAME_LONG = `Keep the name to ${NAME_MAX} characters.`;
export const MESSAGE_TYPE_LONG = `Keep the type to ${TYPE_MAX} characters.`;
export const MESSAGE_DESCRIPTION_LONG = `Keep the description to ${DESCRIPTION_MAX.toLocaleString('en-US')} characters.`;
export const MESSAGE_LOCATION_LONG = `Keep the place to ${LOCATION_MAX} characters.`;
/** The edit of an event that has a place: the server refuses a blank one (PATCH events/{id}: location is required when sent). */
export const MESSAGE_LOCATION_REQUIRED = "Enter where the event is. The place can't be cleared.";
export const MESSAGE_STARTS_REQUIRED = 'Choose when the event starts.';
export const MESSAGE_ENDS_INVALID = 'Choose a valid end, or clear it.';
export const MESSAGE_ENDS_BEFORE = "The end can't be before the start.";
export const MESSAGE_PLACES_REQUIRED = `Enter the number of places, from 1 to ${PLACES_MAX.toLocaleString('en-US')}.`;
export const MESSAGE_TEAMS_COUNT = `Choose from ${TEAM_COUNT_MIN} to ${TEAM_COUNT_MAX} teams.`;
export const MESSAGE_PLAYERS_COUNT = `Choose from ${PLAYERS_MIN} to ${PLAYERS_MAX.toLocaleString('en-US')} players for each team.`;
export const MESSAGE_TEAMS_FIX = 'Fix the teams before you create the event.';

/** The sentence for a floor on the places: the event cannot have fewer places than it has people. */
export function messagePlacesFloor(people: number): string {
  return people === 1
    ? 'One person is on this event, so it needs at least 1 place.'
    : `${people} people are on this event, so it needs at least ${people} places.`;
}

/** Characters as a person counts them: an emoji is one, as on the server. */
function charCount(text: string): number {
  return Array.from(text).length;
}

export interface FormRules {
  /** True for the edit form: the places are typed for either kind of event, and there is no team builder. */
  editing?: boolean;
  /** Edit: the people on the event. The places cannot go below it. */
  floor?: number;
  /**
   * Edit of an event that already has a place: the place may be changed but not emptied, because the server refuses a blank
   * location. An event with no place may stay without one (an unchanged place is not sent).
   */
  locationRequired?: boolean;
}

const person = z.custom<Person>((value) => typeof value === 'object' && value !== null && typeof (value as Person).staff_id === 'string');

const teamDraft = z.object({ name: z.string(), leader: person.nullable(), members: z.array(person) });

/** The places typed into the field, or null when they are not a whole number of 1 to 100,000. */
export function placesOf(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= PLACES_MAX ? value : null;
}

/**
 * The rule of the event form. A new event needs a name and a start, an end that is not before it, and either its places (an
 * individual event) or its teams (a team event: how many, how big, and a builder that holds nobody twice). The edit form has the
 * places for either kind of event, and they may not go below the people already on it.
 */
export function makeEventFormSchema(rules: FormRules = {}) {
  const { editing = false, floor = 0, locationRequired = false } = rules;
  return z
    .object({
      name: z.string(),
      type: z.string(),
      description: z.string(),
      starts_at: z.string(),
      ends_at: z.string(),
      location: z.string(),
      visibility: z.enum(VISIBILITIES),
      mode: z.enum(['individual', 'team']),
      places: z.string(),
      team_count: z.number(),
      players_per_team: z.number(),
      team_join_mode: z.enum(['prefill', 'join_later']),
      teams: z.array(teamDraft),
      notify: z.boolean(),
      notify_channel: z.enum(['app', 'whatsapp', 'email', 'both']),
    })
    .superRefine((values, ctx) => {
      const add = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });

      const name = values.name.trim();
      if (name === '') add('name', MESSAGE_NAME_REQUIRED);
      else if (charCount(name) > NAME_MAX) add('name', MESSAGE_NAME_LONG);
      if (charCount(values.type.trim()) > TYPE_MAX) add('type', MESSAGE_TYPE_LONG);
      if (charCount(values.description.trim()) > DESCRIPTION_MAX) add('description', MESSAGE_DESCRIPTION_LONG);
      const location = values.location.trim();
      if (location === '' && locationRequired) add('location', MESSAGE_LOCATION_REQUIRED);
      else if (charCount(location) > LOCATION_MAX) add('location', MESSAGE_LOCATION_LONG);

      const starts = values.starts_at === '' ? null : parseIso(values.starts_at);
      if (starts === null) add('starts_at', MESSAGE_STARTS_REQUIRED);
      if (values.ends_at !== '') {
        const ends = parseIso(values.ends_at);
        if (ends === null) add('ends_at', MESSAGE_ENDS_INVALID);
        // Equal is fine, as on the server: only an end that is earlier is refused.
        else if (starts !== null && compareMoments(ends, starts) < 0) add('ends_at', MESSAGE_ENDS_BEFORE);
      }

      if (editing || values.mode === 'individual') {
        const places = placesOf(values.places);
        if (places === null) add('places', MESSAGE_PLACES_REQUIRED);
        else if (places < floor) add('places', messagePlacesFloor(floor));
        return;
      }

      const countOk = Number.isInteger(values.team_count) && values.team_count >= TEAM_COUNT_MIN && values.team_count <= TEAM_COUNT_MAX;
      const playersOk = Number.isInteger(values.players_per_team) && values.players_per_team >= PLAYERS_MIN && values.players_per_team <= PLAYERS_MAX;
      if (!countOk) add('team_count', MESSAGE_TEAMS_COUNT);
      if (!playersOk) add('players_per_team', MESSAGE_PLAYERS_COUNT);
      if (countOk && playersOk && teamIssues(values.teams, values.players_per_team, values.team_join_mode).length > 0) {
        add('teams', MESSAGE_TEAMS_FIX);
      }
    });
}

/** The names of the inputs: a server message for any other field has no input to sit under. */
export const FIELD_NAMES = [
  'name',
  'type',
  'description',
  'starts_at',
  'ends_at',
  'location',
  'visibility',
  'mode',
  'places',
  'team_count',
  'players_per_team',
  'team_join_mode',
  'teams',
  'notify',
  'notify_channel',
] as const;

/** The server's field name for the places is `max_participants`; the form calls the input `places`. */
export const SERVER_FIELD_MAP: Readonly<Record<string, string>> = { max_participants: 'places' };

// ---------------------------------------------------------------------------------------------------------
// The values
// ---------------------------------------------------------------------------------------------------------

/** What a new event's form starts from: Private, for individuals, two teams of five set later by the people, nobody told yet. */
export function emptyFormValues(): EventFormValues {
  return {
    name: '',
    type: '',
    description: '',
    starts_at: '',
    ends_at: '',
    location: '',
    visibility: 'Private',
    mode: 'individual',
    places: '',
    team_count: DEFAULT_TEAM_COUNT,
    players_per_team: DEFAULT_PLAYERS,
    team_join_mode: 'join_later',
    teams: Array.from({ length: DEFAULT_TEAM_COUNT }, (_, index) => emptyTeam(index + 1)),
    notify: false,
    notify_channel: 'app',
  };
}

/** The visibility the server sent, in the form's two words. Anything but "public" is Private, which shows no link. */
export function visibilityOf(value: string | null | undefined): Visibility {
  return typeof value === 'string' && value.trim().toLowerCase() === 'public' ? 'Public' : 'Private';
}

/** What the edit form starts from: the event as it is. */
export function valuesOfEvent(event: EventItem): EventFormValues {
  const join: TeamJoinMode = event.team?.join_mode ?? 'join_later';
  return {
    ...emptyFormValues(),
    name: event.name,
    type: event.type ?? '',
    description: event.description ?? '',
    starts_at: event.starts_at ?? '',
    ends_at: event.ends_at ?? '',
    location: event.location ?? '',
    visibility: visibilityOf(event.visibility),
    mode: event.mode,
    places: String(event.max_participants),
    team_count: event.team?.count ?? DEFAULT_TEAM_COUNT,
    players_per_team: event.team?.players_per_team ?? DEFAULT_PLAYERS,
    team_join_mode: join,
    teams: [],
  };
}

// ---------------------------------------------------------------------------------------------------------
// The bodies
// ---------------------------------------------------------------------------------------------------------

function teamBodies(values: EventFormValues): TeamBody[] {
  const sets = values.team_join_mode === 'prefill';
  return values.teams.slice(0, values.team_count).map((team) => {
    const body: TeamBody = {};
    const name = team.name.trim();
    if (name !== '') body.name = name;
    if (team.leader) body.leader_staff_id = team.leader.staff_id;
    if (sets && team.members.length > 0) body.member_staff_ids = team.members.map((member) => member.staff_id);
    return body;
  });
}

/**
 * The body of POST /events. Blank optional texts are left out; a team event sends its teams (exactly as many as it has) and its
 * places as teams x players; `notify` is always said, and its channel only when the staff are to be told.
 */
export function buildCreateBody(values: EventFormValues): CreateEventBody {
  const team = values.mode === 'team';
  const body: CreateEventBody = {
    name: values.name.trim(),
    starts_at: values.starts_at,
    max_participants: team ? totalPlaces(values.team_count, values.players_per_team) : (placesOf(values.places) ?? 0),
    visibility: values.visibility,
    mode: values.mode,
    notify: values.notify,
  };
  const type = values.type.trim();
  const description = values.description.trim();
  const location = values.location.trim();
  if (type !== '') body.type = type;
  if (description !== '') body.description = description;
  if (location !== '') body.location = location;
  if (values.ends_at !== '') body.ends_at = values.ends_at;
  if (values.notify) body.notify_channel = values.notify_channel;
  if (team) {
    body.team_count = values.team_count;
    body.players_per_team = values.players_per_team;
    body.team_join_mode = values.team_join_mode;
    body.teams = teamBodies(values);
  }
  return body;
}

/**
 * The body of PATCH /events/{id}: only what is different from the values the form started with. An emptied type, description or
 * end is `null` (the server clears it); the name, the start, the place, the places and the visibility are never cleared. An
 * emptied place is never sent: the server refuses a blank location, and the form's rule (`locationRequired`) stops it first.
 */
export function buildUpdateBody(initial: EventFormValues, values: EventFormValues): UpdateEventBody {
  const body: UpdateEventBody = {};
  const name = values.name.trim();
  if (name !== initial.name.trim()) body.name = name;
  const type = values.type.trim();
  if (type !== initial.type.trim()) body.type = type === '' ? null : type;
  const description = values.description.trim();
  if (description !== initial.description.trim()) body.description = description === '' ? null : description;
  if (values.starts_at !== initial.starts_at) body.starts_at = values.starts_at;
  if (values.ends_at !== initial.ends_at) body.ends_at = values.ends_at === '' ? null : values.ends_at;
  const location = values.location.trim();
  if (location !== '' && location !== initial.location.trim()) body.location = location;
  const places = placesOf(values.places);
  if (places !== null && places !== placesOf(initial.places)) body.max_participants = places;
  if (values.visibility !== initial.visibility) body.visibility = values.visibility;
  return body;
}

/** True when a change would send nothing. */
export function isEmptyBody(body: object): boolean {
  return Object.keys(body).length === 0;
}

// ---------------------------------------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------------------------------------

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);

const staffRow = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  department: optionalText,
  position: optionalText,
  avatar_url: optionalText,
});

/** The people of a staff search answer. A row without a staff ID or a name is left out; anything that is not a list is empty. */
export function parseStaff(raw: unknown): Person[] {
  if (!Array.isArray(raw)) return [];
  const people: Person[] = [];
  for (const row of raw) {
    const parsed = staffRow.safeParse(row);
    if (!parsed.success) continue;
    if (parsed.data.staff_id.trim() === '' || parsed.data.name.trim() === '') continue;
    people.push(parsed.data);
  }
  return people;
}

const count = z.coerce.number().int().min(0).catch(0);

/** What a broadcast answered. A count the server leaves out is 0. */
export function parseBroadcastResult(raw: unknown): BroadcastResult {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    queued: count.parse(body.queued),
    invites_created: count.parse(body.invites_created),
    whatsapp_sent: count.parse(body.whatsapp_sent),
    emails_queued: count.parse(body.emails_queued),
  };
}
