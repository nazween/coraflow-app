/**
 * A stand-in portal for the trip endpoints and made-up trips, for the tests of this module only. Nothing here is real: the
 * trips, the places and the people are invented (staff IDs are TEST09xx).
 *
 * The trips are in the year 2099 so that they are "upcoming" whatever the date of the test run. A trip that has already left
 * (`LEFT_AT`) is in 2020.
 */
import { apiError, conflict, notFound, ok, page, type FakeRequest, type FakeServer } from '@/testing';

/** The capabilities of an ordinary person: the module opens, and the launcher tile shows. */
export const CAPS = ['trip.access', 'trip.menu'];

/** 2099-03-14 is a Saturday, 2099-03-15 a Sunday, 2099-03-16 a Monday. */
export const SAT_9 = '2099-03-14T09:00:00+05:00';
export const SAT_17 = '2099-03-14T17:30:00+05:00';
export const SUN_8 = '2099-03-15T08:00:00+05:00';
export const MON_18 = '2099-03-16T18:00:00+05:00';
/** In the past: the trip has left. */
export const LEFT_AT = '2020-01-04T09:00:00+05:00';

export interface WirePerson {
  id: number | null;
  staff_id: string;
  name: string;
  department: string | null;
  position: string | null;
  avatar_url: string | null;
}

/** A made-up person. `n` 1 to 20 gives TEST0901 to TEST0920. */
export function person(n: number, overrides: Partial<WirePerson> = {}): WirePerson {
  return {
    id: 900 + n,
    staff_id: `TEST09${String(n).padStart(2, '0')}`,
    name: `Sample Person ${n}`,
    department: n % 2 === 0 ? 'Front Office' : 'Housekeeping',
    position: 'Team member',
    avatar_url: null,
    ...overrides,
  };
}

/** The signed-in employee of the harness (`meFixture('employee')`): put them in `staff` to put them on a trip. */
export const ME = person(0, { id: 9004, staff_id: 'TEST0004', name: 'Test Employee', department: 'Test Kitchen', position: 'Test Cook' });

export interface WireTrip {
  id: number;
  name: string;
  departure_at: string | null;
  return_at: string | null;
  location: string | null;
  max_participants: number;
  participants_count: number;
  seats_left: number;
  status: string;
  visibility: string;
  department: string | null;
  created_by: WirePerson | null;
  departed: boolean;
  returned: boolean;
  joined: boolean;
  can: { join: boolean; leave: boolean; manage: boolean; roll_call: boolean };
  public_url?: string;
}

/** A trip as the server sends it in a list: open, 2 of 10 places taken, the person is not on it. */
export function trip(overrides: Partial<WireTrip> = {}): WireTrip {
  const max = overrides.max_participants ?? 10;
  const count = overrides.participants_count ?? 2;
  return {
    id: 1,
    name: 'Sandbank picnic',
    departure_at: SAT_9,
    return_at: SAT_17,
    location: 'Sample Sandbank',
    max_participants: max,
    participants_count: count,
    seats_left: Math.max(0, max - count),
    status: 'open',
    visibility: 'Public',
    department: null,
    created_by: person(1, { department: 'Human Resources' }),
    departed: false,
    returned: false,
    joined: false,
    can: { join: true, leave: false, manage: false, roll_call: false },
    ...overrides,
  };
}

export interface WireDetail extends WireTrip {
  staff: { person: WirePerson; present_out?: boolean; present_back?: boolean }[];
  third_party: { id: number; name: string; organization: string | null; contact_number?: string | null }[];
  activity?: { at: string; at_label?: string; text: string }[];
}

/** A trip with the people on it. */
export function detail(overrides: Partial<WireDetail> = {}): WireDetail {
  const staff = overrides.staff ?? [{ person: person(2) }, { person: person(3) }];
  const guests = overrides.third_party ?? [];
  return { ...trip({ participants_count: staff.length + guests.length, ...overrides }), staff, third_party: guests, ...overrides } as WireDetail;
}

/**
 * The state of a stand-in portal: the trips (with their people), and what a join does. `route` installs the endpoints on a
 * server. The rules are the server's: a join checks closed, departed, already joined and full in that order.
 */
export interface Portal {
  trips: WireDetail[];
  /** The ids of the trips a person was refused, in order. */
  refused: number[];
  /**
   * Holds every join and leave until `release()` is called, so a test can look at the screen while the server is still thinking.
   * Answers the function that lets them through.
   */
  hold(): () => void;
  /** The promise the handlers wait for; resolved when nothing is held. */
  gate: Promise<void>;
}

export function createPortal(trips: WireDetail[]): Portal {
  const portal: Portal = {
    trips,
    refused: [],
    gate: Promise.resolve(),
    hold() {
      let release: () => void = () => undefined;
      portal.gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
  return portal;
}

function numbers(trip: WireDetail): void {
  trip.participants_count = trip.staff.length + trip.third_party.length;
  trip.seats_left = Math.max(0, trip.max_participants - trip.participants_count);
}

/** The Trip a list and a join answer: the detail without the people. */
export function asTrip(detailed: WireDetail): WireTrip {
  const { staff: _staff, third_party: _guests, activity: _activity, ...rest } = detailed;
  return rest;
}

/**
 * The trip as the server answers this person: `joined` follows the people on the trip, `leave` follows `joined`, and `join` is
 * allowed only while the trip's own `can.join` says so and nothing stops it.
 */
function forPerson(trip: WireDetail, me: WirePerson): WireDetail {
  const joined = trip.staff.some((entry) => entry.person.staff_id === me.staff_id);
  const open = trip.status === 'open' && !trip.departed && trip.seats_left > 0;
  return { ...trip, joined, can: { ...trip.can, join: trip.can.join && !joined && open, leave: joined } };
}

function findTrip(portal: Portal, request: FakeRequest): WireDetail | undefined {
  return portal.trips.find((candidate) => candidate.id === Number(request.params.id));
}

/** The signed-in person, read from the token's user. */
function meOf(request: FakeRequest): WirePerson {
  const user = request.user?.me.user;
  return person(0, { id: user?.id ?? 9004, staff_id: user?.staff_id ?? 'TEST0004', name: user?.name ?? 'Test Employee', department: user?.department ?? null, position: user?.position ?? null });
}

/** The endpoints of part 1 on a fake server, over the portal's state. */
export function installTripRoutes(server: FakeServer, portal: Portal): FakeServer {
  server.get('/trips', (request) => {
    const scope = String(request.query.scope ?? 'upcoming');
    if (scope !== 'upcoming') return apiError('forbidden', "You don't have access to that list.", 403);
    const me = meOf(request);
    return page(portal.trips.filter((candidate) => candidate.status === 'open').map((candidate) => asTrip(forPerson(candidate, me))));
  });

  server.get('/trips/:id', (request) => {
    const found = findTrip(portal, request);
    return found ? ok(forPerson(found, meOf(request))) : notFound('We could not find that trip.');
  });

  server.get('/trips/:id/participants', (request) => {
    const found = findTrip(portal, request);
    if (!found) return notFound('We could not find that trip.');
    return ok({
      staff: found.staff.map((entry) => ({ person: entry.person })),
      third_party: found.third_party.map(({ id, name, organization }) => ({ id, name, organization })),
      total: found.staff.length + found.third_party.length,
      max: found.max_participants,
    });
  });

  server.post(
    '/trips/:id/join',
    async (request) => {
      await portal.gate;
      const found = findTrip(portal, request);
      if (!found) return notFound('We could not find that trip.');
      const me = meOf(request);
      if (found.status !== 'open') {
        portal.refused.push(found.id);
        return conflict('closed', 'This trip is closed.');
      }
      if (found.departed || (found.departure_at ?? '') < '2025') {
        portal.refused.push(found.id);
        return conflict('departed', 'This trip has already left.');
      }
      if (!found.staff.some((entry) => entry.person.staff_id === me.staff_id)) {
        if (found.seats_left <= 0) {
          portal.refused.push(found.id);
          return conflict('full', 'There are no places left.');
        }
        found.staff.push({ person: me });
      }
      numbers(found);
      return ok(asTrip(forPerson(found, me)));
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/trips/:id/join',
    async (request) => {
      await portal.gate;
      const found = findTrip(portal, request);
      if (!found) return notFound('We could not find that trip.');
      const me = meOf(request);
      if (!found.staff.some((entry) => entry.person.staff_id === me.staff_id)) return conflict('not_joined', 'You are not on this trip.');
      found.staff = found.staff.filter((entry) => entry.person.staff_id !== me.staff_id);
      numbers(found);
      return ok(asTrip(forPerson(found, me)));
    },
    { idempotency: 'required' },
  );

  return server;
}
