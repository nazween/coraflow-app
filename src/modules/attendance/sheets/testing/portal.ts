/**
 * A stand-in for the attendance sheet endpoints of the portal (wave C plan section 7, task C-BE-ATT-01), for tests only. It keeps
 * sheets in memory and answers as the real routes do: the same JSON, `{sheet}` for a write, 201 for a new sheet, 409 `not_draft`, 422
 * with fields. It does not work out the rules a second time: a PATCH sets what it is sent, and a test that needs the server to refuse
 * something says so with `customize`. Everything here is made up: the people and the numbers belong to nobody.
 */
import { conflict, created, notFound, ok, validationFailed, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

export type Raw = Record<string, any>;

export const PERIOD = { key: '2026-11-21', label: '21 Nov 2026 – 20 Dec 2026', start: '2026-11-21', end: '2026-12-20' };
export const NEXT_PERIOD = { key: '2026-12-21', label: '21 Dec 2026 – 20 Jan 2027', start: '2026-12-21', end: '2027-01-20' };
export const PREVIOUS_PERIOD = { key: '2026-10-21', label: '21 Oct 2026 – 20 Nov 2026', start: '2026-10-21', end: '2026-11-20' };

/** The signed-in "employee" fixture of the harness, as the API's person block. */
export const EMPLOYEE = { id: 9004, staff_id: 'TEST0004', name: 'Test Employee', avatar_url: null, department: 'Test Kitchen', position: 'Test Cook' };
export const HOD = { id: 9002, staff_id: 'TEST0002', name: 'Test Hod', avatar_url: null, department: 'Test Kitchen', position: 'Test Head' };
export const OTHER = { id: 9021, staff_id: 'TEST0021', name: 'Test Colleague One', avatar_url: null, department: 'Test Bakery', position: 'Test Baker' };

export const DAY_TYPES = [
  { key: 'work', label: 'Work' },
  { key: 'OFF', label: 'OFF' },
  { key: 'AL', label: 'AL' },
  { key: 'RR', label: 'R&R' },
  { key: 'EL', label: 'EL' },
  { key: 'SL', label: 'SL' },
  { key: 'PH', label: 'PH' },
  { key: 'blank', label: '' },
];

export const TIME_KEYS = ['shift1_in', 'shift1_out', 'break_in', 'break_out', 'shift2_in', 'shift2_out', 'ot_start', 'ot_end'];

export const CAN_DRAFT_OWNER = { edit: true, fill: true, submit: true, withdraw: false, sign: false, send_back: false, return: false, export: true };
export const CAN_NONE = { edit: false, fill: false, submit: false, withdraw: false, sign: false, send_back: false, return: false, export: false };

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Every date from `start` to `end` (inclusive), as "YYYY-MM-DD". */
export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const [y, m, d] = start.split('-').map(Number);
  let at = Date.UTC(y, m - 1, d);
  const [ey, em, ed] = end.split('-').map(Number);
  const last = Date.UTC(ey, em - 1, ed);
  while (at <= last) {
    const date = new Date(at);
    out.push(`${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`);
    at += 86_400_000;
  }
  return out;
}

export function weekdayOf(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

export const USUAL = {
  shift1_in: '09:00',
  shift1_out: '18:00',
  break_in: null,
  break_out: null,
  shift2_in: null,
  shift2_out: null,
  weekly_off_days: [5],
};

/** One row of the sheet under the usual times: OFF on Friday, work otherwise. */
export function rawRow(date: string, overrides: Raw = {}): Raw {
  const off = weekdayOf(date) === 5;
  const times: Raw = Object.fromEntries(TIME_KEYS.map((key) => [key, null]));
  if (!off) {
    times.shift1_in = '09:00';
    times.shift1_out = '18:00';
  }
  return { date, type: off ? 'OFF' : 'work', times, ot_hours: null, ot_typed: false, edited: false, ...overrides };
}

/** A full sheet as `GET /attendance-sheets/{id}` answers it: 30 days, the usual times, the day types and a `can` block. */
export function rawSheet(overrides: Raw = {}): Raw {
  const period = overrides.period ?? PERIOD;
  return {
    id: 301,
    status: 'draft',
    period,
    owner: EMPLOYEE,
    name: EMPLOYEE.name,
    position: EMPLOYEE.position,
    department: EMPLOYEE.department,
    usual: { ...USUAL },
    rows: datesBetween(period.start, period.end).map((date) => rawRow(date)),
    day_types: DAY_TYPES,
    has_staff_signature: true,
    has_hod_signature: false,
    has_last_hod_signature: false,
    return_note: null,
    returned_by: null,
    submitted_at: null,
    approved_at: null,
    approver: null,
    period_ended: true,
    can: { ...CAN_DRAFT_OWNER },
    ...overrides,
  };
}

export function rawSummary(overrides: Raw = {}): Raw {
  return {
    id: 301,
    status: 'draft',
    period: PERIOD,
    owner: EMPLOYEE,
    department: EMPLOYEE.department,
    submitted_at: null,
    approved_at: null,
    return_note: false,
    ...overrides,
  };
}

export function rawList(overrides: Raw = {}): Raw {
  return { mine: [], can_use: true, can_start: true, staff_sheets: [], is_hod: false, to_sign: [], signed: [], is_hr: false, ...overrides };
}

export function rawForm(overrides: Raw = {}): Raw {
  return {
    periods: [PREVIOUS_PERIOD, PERIOD, NEXT_PERIOD],
    current: PERIOD.key,
    selected: PERIOD.key,
    has_last_signature: false,
    staff_choices: [],
    for_user: null,
    ...overrides,
  };
}

export interface AttendancePortal {
  /** The sheets by id, as raw answers. */
  sheets: Record<number, Raw>;
  list: Raw;
  /** The answer of GET /new with no `for`. */
  form: Raw;
  /** The answer of GET /new?for=<staff id>, by staff id. */
  staffForms: Record<string, Raw>;
  /** The id the next POST / makes. */
  nextId: number;
  /** Runs before the default answer of a route; answer a reply to replace it. Keyed like the server's log: "PATCH /attendance-sheets/:id". */
  customize?: Partial<Record<string, (request: FakeRequest) => FakeReply | undefined>>;
}

/** What a PATCH body does to a stored sheet: usual keys are replaced, each day sent is stored as sent and marked edited. */
export function applyPatch(sheet: Raw, body: Raw): void {
  if (body.usual) sheet.usual = { ...sheet.usual, ...body.usual };
  for (const [date, input] of Object.entries<Raw>(body.days ?? {})) {
    const row = sheet.rows.find((candidate: Raw) => candidate.date === date);
    if (!row) continue;
    row.type = input.day_type;
    row.times = Object.fromEntries(TIME_KEYS.map((key) => [key, input[key] ?? null]));
    row.ot_hours = input.ot_hours ?? null;
    row.edited = true;
  }
}

function replyFor(portal: AttendancePortal, key: string, request: FakeRequest): FakeReply | undefined {
  return portal.customize?.[key]?.(request);
}

/** Puts the attendance routes on a fake server. */
export function installAttendanceRoutes(server: FakeServer, start: Partial<AttendancePortal> = {}): AttendancePortal {
  const portal: AttendancePortal = {
    sheets: { 301: rawSheet() },
    list: rawList(),
    form: rawForm(),
    staffForms: {},
    nextId: 400,
    ...start,
  };

  server.get('/attendance-sheets', (request) => replyFor(portal, 'GET /attendance-sheets', request) ?? ok(portal.list));

  server.get('/attendance-sheets/new', (request) => {
    const custom = replyFor(portal, 'GET /attendance-sheets/new', request);
    if (custom) return custom;
    const forStaff = typeof request.query.for === 'string' ? request.query.for : null;
    return ok(forStaff ? (portal.staffForms[forStaff] ?? rawForm({ for_user: OTHER })) : portal.form);
  });

  server.get('/attendance-sheets/:id', (request) => {
    const custom = replyFor(portal, 'GET /attendance-sheets/:id', request);
    if (custom) return custom;
    const sheet = portal.sheets[Number(request.params.id)];
    return sheet ? ok(sheet) : notFound();
  });

  server.patch('/attendance-sheets/:id', (request) => {
    const custom = replyFor(portal, 'PATCH /attendance-sheets/:id', request);
    if (custom) return custom;
    const sheet = portal.sheets[Number(request.params.id)];
    if (!sheet) return notFound();
    if (sheet.status !== 'draft') return conflict('not_draft', 'This sheet is not a draft any more.');
    applyPatch(sheet, request.body as Raw);
    return ok({ sheet });
  });

  server.post(
    '/attendance-sheets',
    (request) => {
      const custom = replyFor(portal, 'POST /attendance-sheets', request);
      if (custom) return custom;
      const body = request.body as Raw;
      const id = portal.nextId++;
      const period = [PREVIOUS_PERIOD, PERIOD, NEXT_PERIOD].find((candidate) => candidate.key === body.period_start);
      if (!period) return validationFailed({ period_start: ['Choose one of the periods on offer.'] });
      const sheet = rawSheet({ id, period });
      portal.sheets[id] = sheet;
      return created({ sheet });
    },
    { idempotency: 'required' },
  );

  server.post('/attendance-sheets/:id/signature', (request) => {
    const custom = replyFor(portal, 'POST /attendance-sheets/:id/signature', request);
    if (custom) return custom;
    const sheet = portal.sheets[Number(request.params.id)];
    if (!sheet) return notFound();
    sheet.has_staff_signature = true;
    return ok({ sheet });
  });

  server.post(
    '/attendance-sheets/:id/submit',
    (request) => {
      const custom = replyFor(portal, 'POST /attendance-sheets/:id/submit', request);
      if (custom) return custom;
      const sheet = portal.sheets[Number(request.params.id)];
      if (!sheet) return notFound();
      sheet.status = 'submitted';
      sheet.submitted_at = '2026-11-22T14:05:00+05:00';
      sheet.can = { ...CAN_NONE, withdraw: true, export: true };
      return ok({ sheet });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/attendance-sheets/:id/withdraw',
    (request) => {
      const custom = replyFor(portal, 'POST /attendance-sheets/:id/withdraw', request);
      if (custom) return custom;
      const sheet = portal.sheets[Number(request.params.id)];
      if (!sheet) return notFound();
      sheet.status = 'draft';
      sheet.submitted_at = null;
      sheet.can = { ...CAN_DRAFT_OWNER };
      return ok({ sheet });
    },
    { idempotency: 'required' },
  );

  return portal;
}
