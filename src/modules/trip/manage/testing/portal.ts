/**
 * A stand-in portal for the endpoints of part 2, for the tests of this folder only. It adds to part 1's stand-in (`../../testing/
 * portal.ts`): the manager's, history and security lists, create (with the same-trip rule), edit, delete, candidates, adding and
 * removing people and guests, the people file, the roll call and the departed and returned marks. Nothing here is real: the trips,
 * the places and the people are invented (staff IDs are TEST09xx).
 */
import {
  apiError,
  conflict,
  created,
  noContent,
  notFound,
  ok,
  page,
  validationFailed,
  type FakeRequest,
  type FakeServer,
} from '@/testing';

import {
  CAPS,
  asTrip,
  createPortal,
  installTripRoutes,
  person,
  type Portal,
  type WireDetail,
  type WirePerson,
} from '../../testing/portal';

/** What a head of department may do: the manager's lists and a new trip. */
export const MANAGE_CAPS = [...CAPS, 'trip.manage_list', 'trip.create'];
/** What the gate needs. */
export const SECURITY_CAPS = [...CAPS, 'trip.security'];

export interface WireSummary {
  total_rows: number;
  added: number;
  unmatched: number;
  duplicates: number;
  skipped_full: number;
  unmatched_list: string[];
}

export const SUMMARY: WireSummary = { total_rows: 5, added: 3, unmatched: 1, duplicates: 1, skipped_full: 0, unmatched_list: ['TEST0999 (Sample Stranger)'] };

export interface ManagePortal extends Portal {
  /** Staff the candidates search can find (the ones already on a trip are left out of its answer). */
  candidates: WirePerson[];
  /** What a people file answers, on create and on import. */
  importSummary: WireSummary;
  /** What every `POST /trips` carried, in order: its fields (a multipart form's text fields as text) and whether a file came with it. */
  creates: { fields: Record<string, unknown>; multipart: boolean; withFile: boolean }[];
  /** Every people file sent to `participants/import`: whether the multipart form held the file in its `file` field. */
  imports: { withFile: boolean }[];
  /** The bodies of every roll call POST, in order. */
  rollCalls: { trip: number; body: { mode: string; staff: { staff_id: string; present: boolean }[]; third_party: { id: number; present: boolean }[] } }[];
  /** Marks the gate made, by `<trip>:<mode>:<s|g>:<id>`. */
  marks: Map<string, boolean>;
  nextTripId: number;
  nextGuestId: number;
}

export function createManagePortal(trips: WireDetail[], candidates: WirePerson[] = []): ManagePortal {
  // Part 1's portal is extended in place: its `hold()` writes to that very object.
  const portal = createPortal(trips) as ManagePortal;
  portal.candidates = candidates;
  portal.importSummary = SUMMARY;
  portal.creates = [];
  portal.imports = [];
  portal.rollCalls = [];
  portal.marks = new Map();
  portal.nextTripId = 100;
  portal.nextGuestId = 500;
  return portal;
}

/**
 * The fields of a request: the JSON body, or the text of a multipart form. The test environment's FormData is the standard one,
 * so a file part reads as text there; whether a file came is asked with `request.form.has(field)`.
 */
function bodyOf(request: FakeRequest): Record<string, unknown> {
  const body = { ...((request.body ?? {}) as Record<string, unknown>) };
  (request.form as unknown as { forEach?: (callback: (value: unknown, key: string) => void) => void } | null)?.forEach?.((value, key) => {
    body[key] = value;
  });
  return body;
}

function has(request: FakeRequest, key: string): boolean {
  return request.user?.me.capabilities.includes(key) === true;
}

const denied = () => apiError('forbidden', "You don't have access to that.", 403);

function over(trip: WireDetail): boolean {
  return (trip.return_at ?? '') < new Date().toISOString();
}

function find(portal: ManagePortal, request: FakeRequest): WireDetail | undefined {
  return portal.trips.find((candidate) => candidate.id === Number(request.params.id));
}

function recount(trip: WireDetail): void {
  trip.participants_count = trip.staff.length + trip.third_party.length;
  trip.seats_left = Math.max(0, trip.max_participants - trip.participants_count);
}

function markOf(portal: ManagePortal, trip: number, mode: 'depart' | 'return', kind: 's' | 'g', id: string | number): boolean {
  return portal.marks.get(`${trip}:${mode}:${kind}:${id}`) === true;
}

function rollCallOf(portal: ManagePortal, trip: WireDetail) {
  return {
    staff: trip.staff.map((entry) => ({
      person: entry.person,
      present_out: markOf(portal, trip.id, 'depart', 's', entry.person.staff_id),
      present_back: markOf(portal, trip.id, 'return', 's', entry.person.staff_id),
    })),
    third_party: trip.third_party.map((guest) => ({
      id: guest.id,
      name: guest.name,
      organization: guest.organization,
      present_out: markOf(portal, trip.id, 'depart', 'g', guest.id),
      present_back: markOf(portal, trip.id, 'return', 'g', guest.id),
    })),
  };
}

/** A made-up trip a manager owns: the manage, edit and people screens open for it. */
export function managed(trip: WireDetail): WireDetail {
  return { ...trip, can: { ...trip.can, manage: true } };
}

/** The endpoints of part 1 and part 2 on a fake server, over the portal's state. */
export function installManageRoutes(server: FakeServer, portal: ManagePortal): FakeServer {
  installTripRoutes(server, portal);

  server.get('/trips', (request) => {
    const scope = String(request.query.scope ?? 'upcoming');
    if ((scope === 'manage' || scope === 'history') && !has(request, 'trip.manage_list')) return denied();
    if (scope === 'security' && !has(request, 'trip.security')) return denied();
    const upcoming = (trip: WireDetail) => trip.status === 'open' && !over(trip);
    const rows = portal.trips.filter((trip) => {
      if (scope === 'history') return !upcoming(trip);
      if (scope === 'security') return !over(trip);
      return upcoming(trip);
    });
    return page(rows.map(asTrip));
  });

  server.post(
    '/trips',
    async (request) => {
      await portal.gate;
      if (!has(request, 'trip.create')) return denied();
      const body = bodyOf(request);
      portal.creates.push({ fields: body, multipart: request.form !== null, withFile: request.form?.has('participants_csv') === true });
      const same = portal.trips.find((trip) => trip.name === body.name && trip.departure_at === body.departure_at && trip.location === body.location);
      if (same) return ok({ trip: same, import: null, existed: true });
      const fields: Record<string, string[]> = {};
      if (typeof body.name !== 'string' || body.name.trim() === '') fields.name = ['Enter a name for the trip.'];
      if (typeof body.departure_at === 'string' && typeof body.return_at === 'string' && body.return_at < body.departure_at) {
        fields.return_at = ['The return must not be before the departure.'];
      }
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      const userPerson = request.user?.me.user;
      const withFile = portal.creates[portal.creates.length - 1].withFile;
      const made: WireDetail = {
        id: portal.nextTripId++,
        name: String(body.name),
        departure_at: String(body.departure_at),
        return_at: String(body.return_at),
        location: String(body.location),
        max_participants: Number(body.max_participants),
        participants_count: 0,
        seats_left: Number(body.max_participants),
        status: 'open',
        visibility: String(body.visibility),
        department: typeof body.department === 'string' ? body.department : null,
        created_by: person(0, { id: userPerson?.id ?? 9002, staff_id: userPerson?.staff_id ?? 'TEST0002', name: userPerson?.name ?? 'Test Hod' }),
        departed: false,
        returned: false,
        joined: false,
        can: { join: true, leave: false, manage: true, roll_call: false },
        staff: [],
        third_party: [],
      };
      portal.trips.push(made);
      return created({ trip: made, import: withFile ? portal.importSummary : null, existed: false });
    },
    { idempotency: 'required' },
  );

  server.patch(
    '/trips/:id',
    async (request) => {
      await portal.gate;
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      if (!found.can.manage) return denied();
      const body = (request.body ?? {}) as Record<string, unknown>;
      const out = typeof body.departure_at === 'string' ? body.departure_at : (found.departure_at ?? '');
      const back = typeof body.return_at === 'string' ? body.return_at : (found.return_at ?? '');
      if (back < out) return validationFailed({ return_at: ['The return must not be before the departure.'] });
      if (typeof body.max_participants === 'number' && body.max_participants < found.participants_count) {
        return validationFailed({ max_participants: [`${found.participants_count} people are on this trip.`] });
      }
      if (typeof body.name === 'string' && portal.trips.some((other) => other.id !== found.id && other.name === body.name && other.departure_at === out && other.location === found.location)) {
        return conflict('duplicate', 'A trip with the same name, time and place exists.');
      }
      if (typeof body.name === 'string') found.name = body.name;
      if (typeof body.departure_at === 'string') found.departure_at = body.departure_at;
      if (typeof body.return_at === 'string') found.return_at = body.return_at;
      if (typeof body.location === 'string') found.location = body.location;
      if (typeof body.max_participants === 'number') found.max_participants = body.max_participants;
      if (typeof body.status === 'string') found.status = body.status.toLowerCase();
      if (typeof body.visibility === 'string') found.visibility = body.visibility;
      recount(found);
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/trips/:id',
    (request) => {
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      if (!found.can.manage) return denied();
      portal.trips = portal.trips.filter((trip) => trip !== found);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.get('/trips/:id/candidates', (request) => {
    const found = find(portal, request);
    if (!found) return notFound('We could not find that trip.');
    if (!found.can.manage) return denied();
    const q = String(request.query.q ?? '').toLowerCase();
    const onTrip = new Set(found.staff.map((entry) => entry.person.staff_id));
    return ok(portal.candidates.filter((candidate) => !onTrip.has(candidate.staff_id) && (q === '' || candidate.name.toLowerCase().includes(q) || candidate.staff_id.toLowerCase().includes(q))));
  });

  server.post(
    '/trips/:id/participants',
    (request) => {
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      if (!found.can.manage) return denied();
      const staffId = String((request.body as { staff_id?: string } | null)?.staff_id ?? '');
      const who = portal.candidates.find((candidate) => candidate.staff_id.toLowerCase() === staffId.toLowerCase());
      if (!who) return validationFailed({ staff_id: ['Nobody has that staff ID.'] });
      if (found.staff.some((entry) => entry.person.staff_id === who.staff_id)) return ok(found);
      if (found.seats_left <= 0) return conflict('full', 'There are no places left.');
      found.staff.push({ person: who });
      recount(found);
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/trips/:id/participants/import',
    (request) => {
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      if (!found.can.manage) return denied();
      portal.imports.push({ withFile: request.form?.has('file') === true });
      return ok(portal.importSummary);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/trips/:id/participants/third-party',
    (request) => {
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      if (!found.can.manage) return denied();
      if (found.seats_left <= 0) return conflict('full', 'There are no places left.');
      const body = (request.body ?? {}) as { name?: string; organization?: string };
      found.third_party.push({ id: portal.nextGuestId++, name: String(body.name), organization: body.organization ?? null });
      recount(found);
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/trips/:id/participants/staff/:staffId',
    (request) => {
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      if (!found.can.manage) return denied();
      if (!found.staff.some((entry) => entry.person.staff_id === request.params.staffId)) return notFound('That person is not on this trip.');
      found.staff = found.staff.filter((entry) => entry.person.staff_id !== request.params.staffId);
      recount(found);
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/trips/:id/participants/third-party/:tpId',
    (request) => {
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      if (!found.can.manage) return denied();
      if (!found.third_party.some((guest) => guest.id === Number(request.params.tpId))) return notFound('That guest is not on this trip.');
      found.third_party = found.third_party.filter((guest) => guest.id !== Number(request.params.tpId));
      recount(found);
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.get('/trips/:id/roll-call', (request) => {
    if (!has(request, 'trip.security')) return denied();
    const found = find(portal, request);
    return found ? ok(rollCallOf(portal, found)) : notFound('We could not find that trip.');
  });

  server.post(
    '/trips/:id/roll-call',
    async (request) => {
      await portal.gate;
      if (!has(request, 'trip.security')) return denied();
      const found = find(portal, request);
      if (!found) return notFound('We could not find that trip.');
      const body = request.body as ManagePortal['rollCalls'][number]['body'];
      if (!body || !Array.isArray(body.staff) || body.staff.length + (body.third_party?.length ?? 0) === 0) {
        return validationFailed({ staff: ['At least one mark is needed.'] });
      }
      portal.rollCalls.push({ trip: found.id, body });
      const mode = body.mode === 'return' ? 'return' : 'depart';
      for (const entry of body.staff) portal.marks.set(`${found.id}:${mode}:s:${entry.staff_id}`, entry.present);
      for (const entry of body.third_party ?? []) portal.marks.set(`${found.id}:${mode}:g:${entry.id}`, entry.present);
      return ok(rollCallOf(portal, found));
    },
    { idempotency: 'required' },
  );

  for (const [path, flag] of [
    ['departed', 'departed'],
    ['returned', 'returned'],
  ] as const) {
    server.post(
      `/trips/:id/${path}`,
      async (request) => {
        await portal.gate;
        if (!has(request, 'trip.security')) return denied();
        const found = find(portal, request);
        if (!found) return notFound('We could not find that trip.');
        found[flag] = true;
        return ok(asTrip(found));
      },
      { idempotency: 'required' },
    );
  }

  return server;
}
