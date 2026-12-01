/**
 * A stand-in for the approver endpoints of the portal (wave A plan 3.5, task A-BE-51), for tests only. It keeps the device requests,
 * the people's WiFi codes and the people who have none in memory, and answers as the real routes do: the same JSON, the same 202,
 * the same 403, 404 and 422, and the plain code in every row of the codes list (the app must not keep it).
 * The on-site machine that applies a reset is a method (`applyChange`), so a test decides when "about a minute" has passed.
 * Everything here is made up: the people, the codes and the reasons belong to nobody.
 */
import {
  apiError,
  forbidden,
  notFound,
  ok,
  page,
  validationFailed,
  type FakeRequest,
  type FakeServer,
} from '@/testing';

export interface WirePerson {
  id: number;
  staff_id: string;
  name: string;
  avatar_url: string | null;
  department: string | null;
}

export interface WireRequest {
  id: number;
  person: WirePerson;
  current_limit: number;
  requested_limit: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  reviewed_at: string | null;
}

export interface WireCode {
  id: number;
  person: WirePerson;
  /** Somebody else's plain code: in every list row and in the user state. */
  code: string | null;
  device_limit: number;
  mac_lock: boolean;
  devices_online: number;
  status: 'active' | 'pending_sync' | 'failed';
  error: string | null;
  last_rotated_at: string | null;
}

export interface AdminPortal {
  requests: WireRequest[];
  codes: WireCode[];
  /** People who have no code row yet. */
  people: WirePerson[];
  /** Every approver route answers 403. */
  forbidden: boolean;
  /** Approve and reject answer this instead of working. */
  decideFails: { status: number; code: string; message: string } | null;
  /** Rows per page of the requests list (null: all of them in one page). */
  pageSize: number | null;
  /** The next codes the on-site machine hands out. */
  nextCodes: string[];
  /** The on-site machine applies the pending change of one person: a new code, status active, nobody online. */
  applyChange(staffId: string): void;
  /** The on-site machine reports the pending change failed. */
  failChange(staffId: string, error?: string): void;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const MALDIVES_OFFSET_MS = 5 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Noon of the Maldives day before today: "Yesterday" whatever the hour the test runs at (a fixed 26 hours ago is not). */
const yesterdayNoon = () => {
  const startOfToday = Math.floor((Date.now() + MALDIVES_OFFSET_MS) / DAY_MS) * DAY_MS - MALDIVES_OFFSET_MS;
  return new Date(startOfToday - DAY_MS / 2).toISOString();
};

export function person(id: number, name: string, department: string | null = 'Housekeeping'): WirePerson {
  return { id, staff_id: `TEST${String(id).padStart(4, '0')}`, name, avatar_url: null, department };
}

export const ALI = person(101, 'Ali Testson', 'Housekeeping');
export const SHAZ = person(102, 'Shaz Testova', 'Spa');
export const NIYAZ = person(103, 'Niyaz Tester', 'Maintenance');
export const NOBODY = person(199, 'Nobody Tested', 'Front Office');

export function request(id: number, who: WirePerson, overrides: Partial<WireRequest> = {}): WireRequest {
  return {
    id,
    person: who,
    current_limit: 1,
    requested_limit: 2,
    reason: 'I use a tablet for the room checklist as well as my phone.',
    status: 'pending',
    created_at: minutesAgo(5),
    reviewed_at: null,
    ...overrides,
  };
}

export function codeRow(id: number, who: WirePerson, overrides: Partial<WireCode> = {}): WireCode {
  return {
    id,
    person: who,
    code: 'coralmoon47',
    device_limit: 2,
    mac_lock: false,
    devices_online: 1,
    status: 'active',
    error: null,
    last_rotated_at: minutesAgo(3 * 24 * 60),
    ...overrides,
  };
}

/** The code that stands for "somebody else's secret" in the tests: nothing of the app may show or keep it unasked. */
export const SECRET_CODE = 'coralmoon47';

function userState(row: WireCode | undefined): Record<string, unknown> {
  if (!row) {
    return {
      id: null,
      exists: false,
      code: null,
      device_limit: null,
      devices_online: 0,
      mac_lock: false,
      status: null,
      error: null,
      last_rotated_at: null,
    };
  }
  return {
    id: row.id,
    exists: true,
    code: row.code,
    device_limit: row.device_limit,
    devices_online: row.devices_online,
    mac_lock: row.mac_lock,
    status: row.status,
    error: row.error,
    last_rotated_at: row.last_rotated_at,
  };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Installs the approver routes on a fake server and returns the state behind them. Pass what a test needs to start from. */
export function installAdminRoutes(server: FakeServer, overrides: Partial<AdminPortal> = {}): AdminPortal {
  const portal: AdminPortal = {
    requests: [request(11, ALI), request(12, SHAZ, { created_at: yesterdayNoon() }), request(13, NIYAZ, { current_limit: 2, requested_limit: 3 })],
    codes: [codeRow(201, ALI), codeRow(202, SHAZ, { code: 'lagoonbreeze88', mac_lock: true, devices_online: 0 }), codeRow(203, NIYAZ, { code: 'sunsetpalm23' })],
    people: [NOBODY],
    forbidden: false,
    decideFails: null,
    pageSize: null,
    nextCodes: ['reefshell61', 'palmreef19', 'shellcoral05'],
    applyChange(staffId: string) {
      const row = portal.codes.find((item) => same(item.person.staff_id, staffId));
      if (!row) return;
      row.code = portal.nextCodes.shift() ?? 'moonpalm12';
      row.status = 'active';
      row.error = null;
      row.devices_online = 0;
      row.last_rotated_at = new Date().toISOString();
    },
    failChange(staffId: string, error = 'The gateway did not answer.') {
      const row = portal.codes.find((item) => same(item.person.staff_id, staffId));
      if (row) {
        row.status = 'failed';
        row.error = error;
      }
    },
    ...overrides,
  };

  const refuse = () => (portal.forbidden ? forbidden() : null);

  server.get('/wifi/device-requests', (req: FakeRequest) => {
    const refused = refuse();
    if (refused) return refused;
    const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
    const rows = portal.requests.filter((item) => status === 'all' || item.status === status).sort((a, b) => b.id - a.id);
    const after = typeof req.query.cursor === 'string' ? Number(req.query.cursor) : null;
    const rest = after === null ? rows : rows.filter((item) => item.id < after);
    const size = portal.pageSize ?? rest.length;
    const slice = rest.slice(0, size);
    const next = rest.length > size && slice.length > 0 ? String(slice[slice.length - 1].id) : null;
    return page(slice, next);
  });

  const decide = (to: 'approved' | 'rejected') => (req: FakeRequest) => {
    const refused = refuse();
    if (refused) return refused;
    if (portal.decideFails) return apiError(portal.decideFails.code, portal.decideFails.message, portal.decideFails.status);
    const row = portal.requests.find((item) => item.id === Number(req.params.id));
    if (!row) return notFound("We couldn't find that request.");
    if (row.status !== 'pending') return validationFailed({}, 'This request was already reviewed.');
    row.status = to;
    row.reviewed_at = new Date().toISOString();
    return ok({ id: row.id, status: row.status });
  };
  server.post('/wifi/device-requests/:id/approve', decide('approved'), { idempotency: 'required' });
  server.post('/wifi/device-requests/:id/reject', decide('rejected'), { idempotency: 'required' });

  server.get('/wifi/admin/codes', (req: FakeRequest) => {
    const refused = refuse();
    if (refused) return refused;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const rows = portal.codes
      .filter((row) =>
        q === '' ||
        [row.person.name, row.person.staff_id, row.person.department ?? ''].some((field) => field.toLowerCase().includes(q)),
      )
      .slice(0, 50)
      .map((row) => ({
        id: row.id,
        person: row.person,
        code: row.code,
        device_limit: row.device_limit,
        mac_lock: row.mac_lock,
        devices_online: row.devices_online,
        status: row.status,
        last_rotated_at: row.last_rotated_at,
      }));
    return ok(rows);
  });

  server.post(
    '/wifi/admin/codes/:id/reset',
    (req: FakeRequest) => {
      const refused = refuse();
      if (refused) return refused;
      const row = portal.codes.find((item) => item.id === Number(req.params.id));
      if (!row) return notFound("We couldn't find that WiFi code.");
      if (row.status === 'pending_sync') return validationFailed({}, 'A change for this person is already in progress.');
      row.status = 'pending_sync';
      return ok({ id: row.id, status: row.status }, {}, 202);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/wifi/admin/codes/:id/mac-lock',
    (req: FakeRequest) => {
      const refused = refuse();
      if (refused) return refused;
      const row = portal.codes.find((item) => item.id === Number(req.params.id));
      if (!row) return notFound("We couldn't find that WiFi code.");
      const enabled = (req.body as { enabled?: unknown } | null)?.enabled;
      if (typeof enabled !== 'boolean') return validationFailed({ enabled: ['The enabled field must be true or false.'] });
      if (row.status === 'pending_sync') return validationFailed({}, 'A change for this person is already in progress.');
      row.mac_lock = enabled;
      row.status = 'pending_sync';
      return ok({ id: row.id, status: row.status, mac_lock: row.mac_lock }, {}, 202);
    },
    { idempotency: 'required' },
  );

  server.get('/wifi/admin/users/:staffId', (req: FakeRequest) => {
    const refused = refuse();
    if (refused) return refused;
    const staffId = String(req.params.staffId);
    const row = portal.codes.find((item) => same(item.person.staff_id, staffId));
    if (!row && !portal.people.some((item) => same(item.staff_id, staffId))) return notFound("We couldn't find that person.");
    return ok(userState(row));
  });

  server.post(
    '/wifi/admin/users/:staffId/reset',
    (req: FakeRequest) => {
      const refused = refuse();
      if (refused) return refused;
      const staffId = String(req.params.staffId);
      let row = portal.codes.find((item) => same(item.person.staff_id, staffId));
      if (!row) {
        const known = portal.people.find((item) => same(item.staff_id, staffId));
        if (!known) return notFound("We couldn't find that person.");
        row = codeRow(300 + known.id, known, { code: null, device_limit: 1, devices_online: 0, last_rotated_at: null });
        portal.codes.push(row);
        portal.people = portal.people.filter((item) => item !== known);
      } else if (row.status === 'pending_sync') {
        return validationFailed({}, 'A change for this person is already in progress.');
      }
      row.status = 'pending_sync';
      return ok(userState(row), {}, 202);
    },
    { idempotency: 'required' },
  );

  return portal;
}
