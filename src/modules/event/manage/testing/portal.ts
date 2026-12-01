/**
 * A stand-in portal for the manage endpoints of the event module, on top of part 1's (`../../testing/portal.ts`), for the tests of
 * part 2 only. Nothing here is real: the events and the people are invented (staff IDs are TEST07xx).
 *
 * It applies the rules of the server (wave B plan 3.4, `docs/coraflow-native/api-v1/event_manage.md`): a create needs a name and an
 * end that is not before the start, and a team event's leaders are unique and nobody is on two teams; a change changes only the
 * fields it sends, refuses a blank location, and may not take the places below the people on the event; a delete takes the
 * event, its teams and its people; a new number of places may not be below the people on it; a broadcast takes a 60 second lock per event, so a second one is a 409
 * `recently_sent`. Every answer is worked out from the state, so a test can look at what the server holds afterwards.
 */
import {
  conflict,
  created,
  noContent,
  notFound,
  ok,
  validationFailed,
  page,
  type FakeRequest,
  type FakeServer,
} from '@/testing';

import {
  CAPS,
  eventFor,
  individual,
  installEventRoutes,
  person,
  wireEvent,
  type Portal,
  type PortalEvent,
  type Registration,
  type WireEvent,
  type WirePerson,
} from '../../testing/portal';

/** What a person who may make events can do: open the module, see it in the launcher, and create. */
export const MANAGER_CAPS = [...CAPS, 'event.create'];

/** What a manager of an event may do with it. */
export const MANAGE_CAN = { join: false, leave: false, manage: true, broadcast: true, delete: true };

export const PUBLIC_URL = 'https://portal.example.test/events/join/abc123';

/** Twelve made-up members of staff for the team builder to find: TEST0721 to TEST0732. */
export const STAFF: WirePerson[] = Array.from({ length: 12 }, (_, index) => person(21 + index));

/** An individual event a manager can manage, with `people` already on it. Public, so it has a link. */
export function managed(overrides: Partial<WireEvent> = {}, people: number[] = [2, 3]): PortalEvent {
  return individual({ id: 1, max_participants: 10, visibility: 'Public', public_url: PUBLIC_URL, can: { ...MANAGE_CAN }, ...overrides }, people);
}

export interface ManagePortal extends Portal {
  /** What each broadcast the server accepted was: the event and the channel. */
  broadcasts: { id: number; channel: string }[];
  /** The events that have a broadcast lock: a second broadcast of one is refused. */
  locked: Set<number>;
  /** What the server says a broadcast did. */
  broadcastResult: { queued: number; invites_created: number; whatsapp_sent: number; emails_queued: number };
}

export function createManagePortal(events: PortalEvent[]): ManagePortal {
  return {
    events,
    refused: [],
    hold: null,
    broadcasts: [],
    locked: new Set<number>(),
    broadcastResult: { queued: 1, invites_created: 0, whatsapp_sent: 0, emails_queued: 0 },
  };
}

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

function find(portal: Portal, request: FakeRequest): PortalEvent | undefined {
  return portal.events.find((candidate) => candidate.event.id === Number(request.params.id));
}

interface TeamBody {
  name?: string;
  leader_staff_id?: string;
  member_staff_ids?: string[];
}

interface CreateBody {
  name?: string;
  type?: string;
  description?: string;
  starts_at?: string;
  ends_at?: string;
  location?: string;
  max_participants?: number;
  visibility?: string;
  mode?: string;
  team_count?: number;
  players_per_team?: number;
  team_join_mode?: 'prefill' | 'join_later';
  teams?: TeamBody[];
}

function staffById(staffId: string): WirePerson | undefined {
  return STAFF.find((candidate) => candidate.staff_id.toLowerCase() === staffId.toLowerCase());
}

/** Installs part 1's routes and then the manage routes over them. The staff search goes first: `/events/:id` would take it. */
export function installManageRoutes(server: FakeServer, portal: ManagePortal): FakeServer {
  server.get('/events/staff-search', (request) => {
    const q = String(request.query.q ?? '').toLowerCase();
    const found = STAFF.filter((candidate) => q === '' || candidate.name.toLowerCase().includes(q) || candidate.staff_id.toLowerCase().includes(q));
    return ok(found.slice(0, Number(request.query.limit ?? 20)));
  });

  installEventRoutes(server, portal);

  // The manage list is every event, newest first; the other scopes are part 1's.
  server.get('/events', (request) => {
    const scope = String(request.query.scope ?? 'upcoming');
    const me = meOf(request);
    const upcoming = (state: PortalEvent) => state.event.status.toLowerCase() === 'open' && !isOver(state.event);
    const wanted =
      scope === 'manage' ? portal.events : scope === 'history' ? portal.events.filter((state) => !upcoming(state)) : portal.events.filter(upcoming);
    return page(wanted.map((state) => eventFor(state, me)));
  });

  server.post(
    '/events',
    async (request) => {
      await portal.hold;
      const body = (request.body ?? {}) as CreateBody;
      const fields: Record<string, string[]> = {};
      if (!String(body.name ?? '').trim()) fields.name = ['The name field is required.'];
      if (!body.starts_at) fields.starts_at = ['The starts at field is required.'];
      if (body.ends_at && body.starts_at && body.ends_at < body.starts_at) fields.ends_at = ['The end cannot be before the start.'];
      const team = body.mode === 'team';
      const leaders = (body.teams ?? []).map((item) => item.leader_staff_id).filter((id): id is string => Boolean(id));
      if (new Set(leaders.map((id) => id.toLowerCase())).size !== leaders.length) fields['teams.1.leader_staff_id'] = ['Team leaders must be unique.'];
      if (Object.keys(fields).length > 0) return validationFailed(fields);

      const me = meOf(request);
      const id = Math.max(0, ...portal.events.map((state) => state.event.id)) + 1;
      const registrations: Registration[] = [];
      const teams = team
        ? Array.from({ length: body.team_count ?? 0 }, (_, index) => {
            const draft = body.teams?.[index] ?? {};
            const teamId = id * 100 + index + 1;
            const leader = draft.leader_staff_id ? staffById(draft.leader_staff_id) : undefined;
            if (leader) registrations.push({ person: leader, team_id: teamId, role: 'leader', joined_at: '2099-03-01T08:00:00+05:00' });
            if (body.team_join_mode === 'prefill') {
              for (const staffId of draft.member_staff_ids ?? []) {
                const member = staffById(staffId);
                if (member) registrations.push({ person: member, team_id: teamId, role: 'member', joined_at: '2099-03-01T08:00:00+05:00' });
              }
            }
            return { id: teamId, number: index + 1, name: draft.name?.trim() ? draft.name.trim() : `Team ${index + 1}` };
          })
        : [];
      const event = wireEvent({
        id,
        name: String(body.name).trim(),
        type: body.type ?? null,
        description: body.description ?? null,
        starts_at: body.starts_at ?? null,
        ends_at: body.ends_at ?? null,
        location: body.location ?? null,
        mode: team ? 'team' : 'individual',
        max_participants: team ? (body.team_count ?? 0) * (body.players_per_team ?? 0) : (body.max_participants ?? 0),
        participants_count: registrations.length,
        visibility: body.visibility ?? 'Private',
        created_by: me,
        team: team ? { count: body.team_count ?? 0, players_per_team: body.players_per_team ?? 0, join_mode: body.team_join_mode ?? 'join_later' } : null,
        can: { ...MANAGE_CAN },
        ...(body.visibility === 'Public' ? { public_url: `https://portal.example.test/events/join/new${id}` } : {}),
      });
      const state: PortalEvent = { event, teams, registrations };
      portal.events.unshift(state);
      return created({ ...eventFor(state, me), ...(team ? { teams: [] } : {}) });
    },
    { idempotency: 'required' },
  );

  server.patch(
    '/events/:id',
    async (request) => {
      await portal.hold;
      const state = find(portal, request);
      if (!state) return notFound('We could not find that event.');
      const body = (request.body ?? {}) as Record<string, unknown>;
      const event = state.event;
      // As EventManageController::update: 'location' => ['sometimes', 'required', ...]: sent, it may not be blank.
      if ('location' in body && (typeof body.location !== 'string' || body.location.trim() === '')) {
        return validationFailed({ location: ['The location field is required.'] });
      }
      if (typeof body.max_participants === 'number' && body.max_participants < state.registrations.length) {
        return validationFailed({ max_participants: [`New capacity (${body.max_participants}) cannot be less than current participants (${state.registrations.length}).`] });
      }
      const next = { ...event, ...body } as WireEvent;
      if (next.ends_at && next.starts_at && next.ends_at < next.starts_at) return validationFailed({ ends_at: ['The end cannot be before the start.'] });
      if (body.visibility === 'Private') delete next.public_url;
      if (body.visibility === 'Public' && !next.public_url) next.public_url = `https://portal.example.test/events/join/made${event.id}`;
      state.event = next;
      return ok(eventFor(state, meOf(request)));
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/events/:id',
    async (request) => {
      await portal.hold;
      const state = find(portal, request);
      if (!state) return notFound('We could not find that event.');
      portal.events = portal.events.filter((candidate) => candidate !== state);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.patch(
    '/events/:id/capacity',
    async (request) => {
      await portal.hold;
      const state = find(portal, request);
      if (!state) return notFound('We could not find that event.');
      const places = Number((request.body as { max_participants?: number } | undefined)?.max_participants);
      if (!Number.isInteger(places) || places < 1) return validationFailed({ max_participants: ['Enter the number of places.'] });
      if (places < state.registrations.length) {
        return validationFailed({ max_participants: [`New capacity (${places}) cannot be less than current participants (${state.registrations.length}).`] });
      }
      state.event = { ...state.event, max_participants: places };
      return ok(eventFor(state, meOf(request)));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/events/:id/broadcast',
    async (request) => {
      await portal.hold;
      const state = find(portal, request);
      if (!state) return notFound('We could not find that event.');
      const id = state.event.id;
      if (portal.locked.has(id)) return conflict('recently_sent', 'This event was announced a moment ago. Try again in a minute.');
      const channel = String((request.body as { channel?: string } | undefined)?.channel ?? '');
      if (!['app', 'whatsapp', 'email', 'both'].includes(channel)) return validationFailed({ channel: ['Choose a way to tell staff.'] });
      portal.locked.add(id);
      portal.broadcasts.push({ id, channel });
      return ok(portal.broadcastResult);
    },
    { idempotency: 'required' },
  );

  return server;
}
