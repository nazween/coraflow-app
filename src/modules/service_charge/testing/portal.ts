/**
 * A stand-in for the portal's service charge routes (docs/coraflow-native/api-v1/service-charge.md), for the tests of this
 * module. It keeps the months in memory and answers as the real routes do: the shapes of the answers, 403 for a person without
 * `service_charge.manage`, 422 with the server's field names, the Idempotency-Key rule, 201 for a new month and 200 for one that
 * was there, and 204 for a delete. Nothing here can reach a real server. Tests only.
 *
 * The website's notification rule is modelled too (`portal.notified`): saving a month whose amount is new or changed notifies
 * every staff member once, and a save that only changes the notes notifies nobody. No real notification is ever sent.
 */
import { forbidden, noContent, notFound, ok, paged, validationFailed, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

import { ACCESS_CAP, MANAGE_CAP } from '../keys';

export { ACCESS_CAP, MANAGE_CAP };
export const PER_PAGE = 12;

/** A person as PersonRef writes one: exactly five keys. */
export interface PortalPerson {
  id: number;
  staff_id: string;
  name: string;
  avatar_url: string;
  department: string | null;
}

/** One row of the `service_charges` table: it keeps staff codes; the people are looked up when a page is answered. */
export interface PortalMonth {
  id: number;
  month: string;
  amount: number;
  currency: string;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ServiceChargePortal {
  months: PortalMonth[];
  /** The people the staff codes of the table belong to, by staff code. A code that is not here belongs to nobody any more. */
  people: Record<string, PortalPerson>;
  /** How many times the website's rule notified every staff member (a new month, or a changed amount). */
  notified: number;
  /** "Today" for the stand-in, the month of the resort's clock: "2026-11". */
  today: string;
  /** The moment the stand-in writes to `updated_at` and `created_at`: ISO 8601 with the resort's offset. */
  now: string;
  /** How many saves and deletes the manager routes applied. */
  saves: number;
  deletes: number;
}

/** Made-up people (nobody real): the manager who added the seed months and the one who changed the newest. */
export const PEOPLE: Record<'admin' | 'hod', PortalPerson> = {
  admin: { id: 9101, staff_id: 'TEST0101', name: 'Test Manager One', avatar_url: '', department: 'Test Operations' },
  hod: { id: 9102, staff_id: 'TEST0102', name: 'Test Manager Two', avatar_url: '', department: 'Test Kitchen' },
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "November 2026" for "2026-11", as the server writes it. */
export function monthName(month: string): string {
  const [year, index] = month.split('-');
  return `${MONTHS[Number(index) - 1]} ${year}`;
}

/** Six months up to November 2026, newest first, as the website's list shows them. */
export function seedMonths(): PortalMonth[] {
  const rows: [string, number, string | null, string][] = [
    ['2026-11', 1500.5, 'Paid with the November salary', '2026-11-20T14:30:00+05:00'],
    ['2026-10', 1490, null, '2026-11-01T09:00:00+05:00'],
    ['2026-09', 1380.2, 'Test note for September', '2026-10-01T09:00:00+05:00'],
    ['2026-08', 1425.75, null, '2026-09-01T09:00:00+05:00'],
    ['2026-07', 1310, null, '2026-08-01T09:00:00+05:00'],
    ['2026-06', 1200.5, null, '2026-07-01T09:00:00+05:00'],
  ];
  return rows.map(([month, amount, notes, updated_at], index) => ({
    id: 100 - index,
    month,
    amount,
    currency: 'USD',
    notes,
    created_by: PEOPLE.admin.staff_id,
    updated_by: index === 0 ? PEOPLE.hod.staff_id : PEOPLE.admin.staff_id,
    created_at: `2026-0${6 + index}-01T09:00:00+05:00`,
    updated_at,
  }));
}

export function createPortal(options: { months?: PortalMonth[]; notified?: number } = {}): ServiceChargePortal {
  return {
    months: options.months ?? seedMonths(),
    people: {
      [PEOPLE.admin.staff_id]: PEOPLE.admin,
      [PEOPLE.hod.staff_id]: PEOPLE.hod,
      // The fixture person a test signs in as (src/testing/fixtures.ts), so a row they save names them.
      TEST0001: { id: 9001, staff_id: 'TEST0001', name: 'Test Admin', avatar_url: '', department: 'Test Operations' },
    },
    notified: options.notified ?? 0,
    today: '2026-11',
    now: '2026-12-23T10:00:00+05:00',
    saves: 0,
    deletes: 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The shapes of the answers
// ---------------------------------------------------------------------------------------------------------------

const newestFirst = (a: PortalMonth, b: PortalMonth) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0);

/** The public shape of one month. */
export function monthJson(row: PortalMonth) {
  return { id: row.id, month: row.month, month_name: monthName(row.month), amount: row.amount, currency: row.currency, notes: row.notes };
}

/** The manage shape: the public one plus who wrote it and when. A code that belongs to nobody gives null. */
export function manageJson(portal: ServiceChargePortal, row: PortalMonth) {
  const person = (code: string | null) => (code !== null && portal.people[code] !== undefined ? portal.people[code] : null);
  return {
    ...monthJson(row),
    created_by: person(row.created_by),
    updated_by: person(row.updated_by),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** `GET /service-charge`: the last six months, the latest, this month's when it is recorded, and the manage rule. */
export function summaryJson(portal: ServiceChargePortal, canManage: boolean) {
  const sorted = [...portal.months].sort(newestFirst);
  const current = sorted.find((row) => row.month === portal.today) ?? null;
  return {
    current_month: current ? monthJson(current) : null,
    latest: sorted.length > 0 ? monthJson(sorted[0]) : null,
    months: sorted.slice(0, 6).map(monthJson),
    can_manage: canManage,
  };
}

/** `GET /service-charge/current`: the newest month, or nulls when nothing is recorded. */
export function currentJson(portal: ServiceChargePortal) {
  const sorted = [...portal.months].sort(newestFirst);
  if (sorted.length === 0) return { has_data: false, month: null, month_name: null, amount: null, currency: null };
  const latest = sorted[0];
  return { has_data: true, month: latest.month, month_name: monthName(latest.month), amount: latest.amount, currency: latest.currency };
}

// ---------------------------------------------------------------------------------------------------------------
// The manager routes
// ---------------------------------------------------------------------------------------------------------------

/** The staff code of the signed-in person, as the website's save writes it into `updated_by`. */
function staffCodeOf(request: FakeRequest): string {
  return request.user?.me.user.staff_id ?? '';
}

function canManage(request: FakeRequest): boolean {
  return request.user?.me.capabilities.includes(MANAGE_CAP) === true;
}

/** 403 for a person who may not manage: the real routes check it before anything else. */
function guard(request: FakeRequest): FakeReply | null {
  return canManage(request) ? null : forbidden();
}

/** `?page=`: a whole number from 1 up, else 422 with `fields.page`. An empty value is the first page. */
function pageOf(request: FakeRequest): number | FakeReply {
  const raw = request.query.page;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === '') return 1;
  const page = Number(value);
  if (!/^\d+$/.test(value) || page < 1 || page > 100000) return validationFailed({ page: ['The page must be at least 1.'] });
  return page;
}

/** `date_format:Y-m` with a real month. */
function isRealMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** The server's rules for a save (`ManageController::store`). The field names it refused, or null when the body passes. */
function validate(body: unknown): Record<string, string[]> | null {
  const input = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const fields: Record<string, string[]> = {};
  if (!isRealMonth(input.month)) fields.month = ['The month field must be a valid month.'];
  const amount = input.amount;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) fields.amount = ['The amount field is required.'];
  else if (amount < 0 || amount > 99999999.99) fields.amount = ['The amount may not be greater than 99999999.99.'];
  if (input.notes !== undefined && input.notes !== null && (typeof input.notes !== 'string' || input.notes.length > 500)) {
    fields.notes = ['The notes may not be greater than 500 characters.'];
  }
  return Object.keys(fields).length === 0 ? null : fields;
}

function store(portal: ServiceChargePortal, request: FakeRequest): FakeReply {
  const refused = validate(request.body);
  if (refused) return validationFailed(refused);
  const body = request.body as { month: string; amount: number; notes?: string | null };
  const amount = Math.round(body.amount * 100) / 100;
  const existed = portal.months.find((row) => row.month === body.month) ?? null;

  // The website's rule: everybody is told when the amount is new or changed, once. A save that only changes the notes tells nobody.
  if (existed === null || existed.amount !== amount) portal.notified += 1;

  // Notes are saved as sent: an empty text clears them.
  const notes = typeof body.notes === 'string' && body.notes !== '' ? body.notes : null;
  const code = staffCodeOf(request);
  portal.saves += 1;
  if (existed) {
    existed.amount = amount;
    existed.notes = notes;
    existed.updated_by = code;
    existed.updated_at = portal.now;
    return ok({ charge: manageJson(portal, existed), created: false });
  }
  const row: PortalMonth = {
    id: Math.max(0, ...portal.months.map((item) => item.id)) + 1,
    month: body.month,
    amount,
    currency: 'USD',
    notes,
    created_by: code,
    updated_by: code,
    created_at: portal.now,
    updated_at: portal.now,
  };
  portal.months.push(row);
  return ok({ charge: manageJson(portal, row), created: true }, {}, 201);
}

function destroy(portal: ServiceChargePortal, request: FakeRequest): FakeReply {
  // A path that is not a number is the generic 404; an id that is not there is 404 too.
  if (!/^\d{1,18}$/.test(request.params.id)) return notFound();
  const index = portal.months.findIndex((row) => row.id === Number(request.params.id));
  if (index === -1) return notFound();
  portal.months.splice(index, 1);
  portal.deletes += 1;
  return noContent();
}

/** Adds the five routes to a fake server. Answers the portal they read and write, for a test to change or inspect. */
export function installServiceChargeRoutes(server: FakeServer, portal: ServiceChargePortal = createPortal()): ServiceChargePortal {
  server.get('/service-charge', (request) => ok(summaryJson(portal, canManage(request))));
  server.get('/service-charge/current', () => ok(currentJson(portal)));
  server.get('/admin/service-charge', (request) => {
    const denied = guard(request);
    if (denied) return denied;
    const page = pageOf(request);
    if (typeof page !== 'number') return page;
    const sorted = [...portal.months].sort(newestFirst);
    const rows = sorted.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((row) => manageJson(portal, row));
    return paged(rows, { page, per_page: PER_PAGE, total: sorted.length });
  });
  server.post('/admin/service-charge', (request) => guard(request) ?? store(portal, request), { idempotency: 'required' });
  server.delete('/admin/service-charge/:id', (request) => guard(request) ?? destroy(portal, request), { idempotency: 'required' });
  return portal;
}
