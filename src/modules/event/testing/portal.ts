/**
 * A stand-in portal for the event endpoints and made-up events, for the tests of this module only. Nothing here is real: the
 * events, the places and the people are invented (staff IDs are TEST07xx).
 *
 * The events are in the year 2099 so that they are "upcoming" whatever the date of the test run. An event that is over
 * (`PAST_START`) is in 2020.
 *
 * The state is the portal's own: each event keeps its registrations (who, in which team, as what), and every answer is worked out
 * from them with the rules of the server (wave B plan 3.4): a join checks team event, ended, closed, already joined and full in
 * that order, a team join checks not a team event, final teams, ended, closed, the team, already joined, full and team full.
 */
import { conflict, notFound, ok, page, type FakeRequest, type FakeServer } from '@/testing';

/** The capabilities of an ordinary person: the module opens, and the launcher tile shows. */
export const CAPS = ['event.access', 'event.menu'];

/** 2099-03-14 is a Saturday, 2099-03-15 a Sunday. */
export const SAT_14 = '2099-03-14T14:00:00+05:00';
export const SAT_16 = '2099-03-14T16:00:00+05:00';
export const SUN_9 = '2099-03-15T09:00:00+05:00';
/** In the past: the event is over. */
export const PAST_START = '2020-01-04T14:00:00+05:00';
export const PAST_END = '2020-01-04T16:00:00+05:00';

export interface WirePerson {
  id: number | null;
  staff_id: string;
  name: string;
  department: string | null;
  position: string | null;
  avatar_url: string | null;
}

/** A made-up person. `n` 1 to 40 gives TEST0701 to TEST0740. */
export function person(n: number, overrides: Partial<WirePerson> = {}): WirePerson {
  return {
    id: 700 + n,
    staff_id: `TEST07${String(n).padStart(2, '0')}`,
    name: `Sample Person ${n}`,
    department: n % 2 === 0 ? 'Front Office' : 'Housekeeping',
    position: 'Team member',
    avatar_url: null,
    ...overrides,
  };
}

export interface WireCan {
  join: boolean;
  leave: boolean;
  manage: boolean;
  broadcast: boolean;
  delete: boolean;
}

export interface WireEvent {
  id: number;
  name: string;
  type: string | null;
  description: string | null;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  mode: 'individual' | 'team';
  max_participants: number;
  participants_count: number;
  seats_left: number;
  status: string;
  visibility: string;
  created_by: WirePerson | null;
  team: { count: number; players_per_team: number; join_mode: 'prefill' | 'join_later' } | null;
  joined: boolean;
  my_team_id: number | null;
  can: WireCan;
  public_url?: string;
}

export interface WireTeam {
  id: number;
  number: number;
  name: string;
  leader: WirePerson | null;
  members: { person: WirePerson; role: 'leader' | 'member' }[];
  member_count: number;
  capacity: number;
  is_full: boolean;
}

/** An event as the server sends it in a list: open, individual, 2 of 10 places taken, the person is not on it. */
export function wireEvent(overrides: Partial<WireEvent> = {}): WireEvent {
  const max = overrides.max_participants ?? 10;
  const count = overrides.participants_count ?? 2;
  return {
    id: 1,
    name: 'Beach football',
    type: 'Sport',
    description: 'A friendly match on the sand.',
    starts_at: SAT_14,
    ends_at: SAT_16,
    location: 'Sample Beach',
    mode: 'individual',
    max_participants: max,
    participants_count: count,
    seats_left: Math.max(0, max - count),
    status: 'open',
    visibility: 'Public',
    created_by: person(1, { department: 'Human Resources' }),
    team: null,
    joined: false,
    my_team_id: null,
    can: { join: true, leave: false, manage: false, broadcast: false, delete: false },
    ...overrides,
  };
}

/** The signed-in employee of the test harness (`session: 'employee'`), as a person of the portal. */
export const EMPLOYEE: WirePerson = {
  id: 9004,
  staff_id: 'TEST0004',
  name: 'Test Employee',
  department: 'Test Kitchen',
  position: 'Test Cook',
  avatar_url: null,
};

/** A person of a test: a number for a made-up person, or a person of your own (the employee, for example). */
export type Who = number | WirePerson;

function whoIs(who: Who): WirePerson {
  return typeof who === 'number' ? person(who) : who;
}

/** One registration of the portal's state. */
export interface Registration {
  person: WirePerson;
  /** The team, for a team event. */
  team_id: number | null;
  role: 'leader' | 'member';
  joined_at: string;
}

/** The portal's state of one event: the facts, the teams and who is registered. */
export interface PortalEvent {
  event: WireEvent;
  teams: { id: number; number: number; name: string }[];
  registrations: Registration[];
  /** Kept for the role Admin only. */
  activity?: { at: string; at_label?: string; text: string }[];
}

/** An individual event with `people` already on it (person numbers). */
export function individual(overrides: Partial<WireEvent> = {}, people: Who[] = [2, 3]): PortalEvent {
  const event = wireEvent({ participants_count: people.length, ...overrides });
  return {
    event,
    teams: [],
    registrations: people.map((who, index) => ({
      person: whoIs(who),
      team_id: null,
      role: 'member',
      joined_at: `2099-03-01T${String(index + 1).padStart(2, '0')}:15:00+05:00`,
    })),
  };
}

export interface TeamPlan {
  /** The people of each team; the first is the leader. */
  members: Who[][];
  names?: (string | null)[];
}

/** A team event with its teams filled as `plan` says. `players_per_team` is the team capacity. */
export function teamEvent(overrides: Partial<WireEvent> = {}, plan: TeamPlan = { members: [[2, 3], [4]] }, playersPerTeam = 3): PortalEvent {
  const registrations: Registration[] = [];
  const teams = plan.members.map((members, index) => {
    const id = 10 + index + 1;
    members.forEach((who, order) =>
      registrations.push({ person: whoIs(who), team_id: id, role: order === 0 ? 'leader' : 'member', joined_at: `2099-03-01T0${order + 1}:30:00+05:00` }),
    );
    const name = plan.names?.[index];
    return { id, number: index + 1, name: name === undefined ? `Team ${index + 1}` : (name ?? '') };
  });
  const event = wireEvent({
    mode: 'team',
    name: 'Volleyball cup',
    type: 'Tournament',
    max_participants: teams.length * playersPerTeam,
    participants_count: registrations.length,
    team: { count: teams.length, players_per_team: playersPerTeam, join_mode: 'join_later' },
    ...overrides,
  });
  return { event, teams, registrations };
}

export interface Portal {
  events: PortalEvent[];
  /** The ids of the events a person was refused, in order. */
  refused: number[];
  /** While set, a write waits for it before the server answers: a test looks at the screen in between. */
  hold: Promise<void> | null;
}

export function createPortal(events: PortalEvent[]): Portal {
  return { events, refused: [], hold: null };
}

/** The signed-in person, read from the token's user. */
function meOf(request: FakeRequest): WirePerson {
  const user = request.user?.me.user;
  return person(0, {
    id: user?.id ?? 9004,
    staff_id: user?.staff_id ?? 'TEST0004',
    name: user?.name ?? 'Test Employee',
    department: user?.department ?? null,
    position: user?.position ?? null,
  });
}

const isOver = (event: WireEvent): boolean => (event.ends_at ?? event.starts_at ?? '9999') < '2025';

function teamOf(state: PortalEvent, team: { id: number; number: number; name: string }): WireTeam {
  const members = state.registrations
    .filter((registration) => registration.team_id === team.id)
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'leader' ? -1 : 1))
    .map((registration) => ({ person: registration.person, role: registration.role }));
  const capacity = state.event.team?.players_per_team ?? 0;
  return {
    id: team.id,
    number: team.number,
    name: team.name !== '' ? team.name : `Team ${team.number}`,
    leader: members.find((member) => member.role === 'leader')?.person ?? null,
    members,
    member_count: members.length,
    capacity,
    is_full: members.length >= capacity,
  };
}

/** The Event of the answers, worked out from the registrations for this person. */
export function eventFor(state: PortalEvent, me: WirePerson): WireEvent {
  const mine = state.registrations.find((registration) => registration.person.staff_id === me.staff_id);
  const count = state.registrations.length;
  const seatsLeft = Math.max(0, state.event.max_participants - count);
  const open = state.event.status.toLowerCase() === 'open' && !isOver(state.event);
  const choosable = state.event.mode === 'team' ? state.event.team?.join_mode === 'join_later' : true;
  return {
    ...state.event,
    participants_count: count,
    seats_left: seatsLeft,
    joined: mine !== undefined,
    my_team_id: mine?.team_id ?? null,
    can: {
      ...state.event.can,
      join: mine === undefined && open && seatsLeft > 0 && choosable,
      leave: mine !== undefined && mine.role !== 'leader',
    },
  };
}

function detailFor(state: PortalEvent, request: FakeRequest): WireEvent & { teams?: WireTeam[]; activity?: PortalEvent['activity'] } {
  const answer: WireEvent & { teams?: WireTeam[]; activity?: PortalEvent['activity'] } = { ...eventFor(state, meOf(request)) };
  if (state.event.mode === 'team') answer.teams = state.teams.map((team) => teamOf(state, team));
  if (state.activity && request.user?.me.user.role === 'Admin') answer.activity = state.activity;
  return answer;
}

function find(portal: Portal, request: FakeRequest): PortalEvent | undefined {
  return portal.events.find((candidate) => candidate.event.id === Number(request.params.id));
}

const sentences: Record<string, string> = {
  team_event: 'This is a team event. Please choose a team to join.',
  not_team_event: 'This event is not a team event.',
  teams_final: 'Team assignments are already final for this event.',
  ended: 'This event has already ended.',
  closed: 'This event is not open for joining.',
  full: 'This event is full.',
  team_full: 'This team is full.',
  not_joined: 'You are not registered for this event.',
  leader_cannot_leave: 'Team leaders cannot leave their teams.',
};

function refuse(portal: Portal, state: PortalEvent, reason: string) {
  portal.refused.push(state.event.id);
  return conflict(reason, sentences[reason]);
}

/** The endpoints of part 1 on a fake server, over the portal's state. */
export function installEventRoutes(server: FakeServer, portal: Portal): FakeServer {
  server.get('/events', (request) => {
    const scope = String(request.query.scope ?? 'upcoming');
    const me = meOf(request);
    const upcoming = (state: PortalEvent) => state.event.status.toLowerCase() === 'open' && !isOver(state.event);
    const wanted = scope === 'history' ? portal.events.filter((state) => !upcoming(state)) : portal.events.filter(upcoming);
    return page(wanted.map((state) => eventFor(state, me)));
  });

  server.get('/events/:id', (request) => {
    const state = find(portal, request);
    return state ? ok(detailFor(state, request)) : notFound('We could not find that event.');
  });

  server.get('/events/:id/teams', (request) => {
    const state = find(portal, request);
    return state ? ok(state.teams.map((team) => teamOf(state, team))) : notFound('We could not find that event.');
  });

  server.get('/events/:id/participants', (request) => {
    const state = find(portal, request);
    if (!state) return notFound('We could not find that event.');
    if (state.event.mode === 'team') {
      return ok({ mode: 'team', teams: state.teams.map((team) => teamOf(state, team)), total: state.registrations.length });
    }
    return ok({
      mode: 'individual',
      participants: state.registrations.map((registration) => ({ person: registration.person, joined_at: registration.joined_at })),
      total: state.registrations.length,
    });
  });

  server.post(
    '/events/:id/join',
    async (request) => {
      await portal.hold;
      const state = find(portal, request);
      if (!state) return notFound('We could not find that event.');
      const me = meOf(request);
      if (state.event.mode === 'team') return refuse(portal, state, 'team_event');
      if (isOver(state.event)) return refuse(portal, state, 'ended');
      if (state.event.status.toLowerCase() !== 'open') return refuse(portal, state, 'closed');
      if (!state.registrations.some((registration) => registration.person.staff_id === me.staff_id)) {
        if (state.registrations.length >= state.event.max_participants) return refuse(portal, state, 'full');
        state.registrations.push({ person: me, team_id: null, role: 'member', joined_at: '2099-03-02T08:00:00+05:00' });
      }
      return ok(eventFor(state, me));
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/events/:id/join',
    async (request) => {
      await portal.hold;
      const state = find(portal, request);
      if (!state) return notFound('We could not find that event.');
      const me = meOf(request);
      const mine = state.registrations.find((registration) => registration.person.staff_id === me.staff_id);
      if (!mine) return refuse(portal, state, 'not_joined');
      if (state.event.mode === 'team' && mine.role === 'leader') return refuse(portal, state, 'leader_cannot_leave');
      state.registrations = state.registrations.filter((registration) => registration !== mine);
      return ok(eventFor(state, me));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/events/:id/teams/:teamId/join',
    async (request) => {
      await portal.hold;
      const state = find(portal, request);
      if (!state) return notFound('We could not find that event.');
      const me = meOf(request);
      if (state.event.mode !== 'team') return refuse(portal, state, 'not_team_event');
      if (state.event.team?.join_mode !== 'join_later') return refuse(portal, state, 'teams_final');
      if (isOver(state.event)) return refuse(portal, state, 'ended');
      if (state.event.status.toLowerCase() !== 'open') return refuse(portal, state, 'closed');
      const team = state.teams.find((candidate) => candidate.id === Number(request.params.teamId));
      if (!team) return notFound('We could not find that team.');
      if (!state.registrations.some((registration) => registration.person.staff_id === me.staff_id)) {
        if (state.registrations.length >= state.event.max_participants) return refuse(portal, state, 'full');
        if (teamOf(state, team).is_full) return refuse(portal, state, 'team_full');
        state.registrations.push({ person: me, team_id: team.id, role: 'member', joined_at: '2099-03-02T08:00:00+05:00' });
      }
      return ok(detailFor(state, request));
    },
    { idempotency: 'required' },
  );

  return server;
}

/** Makes the portal hold its answers to writes until `release()` is called. */
export function holdWrites(portal: Portal): () => void {
  let release: () => void = () => undefined;
  portal.hold = new Promise<void>((resolve) => {
    release = () => {
      portal.hold = null;
      resolve();
    };
  });
  return release;
}
