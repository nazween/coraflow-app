/**
 * A stand-in for the exit pass endpoints of the portal (wave B plan 3.1, tasks B-BE-01), for tests only. It keeps a list of passes
 * in memory and answers as the real routes do: the same JSON, 201 for a create, 409 `open_pass_exists`, 422 with fields, 204 for a
 * delete and `{created, skipped}` for an on-behalf request. Everything here is made up: the people, the places and the numbers
 * belong to nobody.
 */
import {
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

export type RawPass = Record<string, any>;

/** "Today" for the stand-in: the form answers it, and the app's rules compare dates with it. */
export const TODAY = '2026-11-20';

export const EMPLOYEE_PERSON = {
  id: 9004,
  staff_id: 'TEST0004',
  name: 'Test Employee',
  department: 'Test Kitchen',
  position: 'Test Cook',
  avatar_url: null,
};

export const COLLEAGUES = [
  { id: 9011, staff_id: 'TEST0011', name: 'Test Colleague One', department: 'Test Kitchen', position: 'Test Cook', avatar_url: null },
  { id: 9012, staff_id: 'TEST0012', name: 'Test Colleague Two', department: 'Test Kitchen', position: 'Test Baker', avatar_url: null },
  { id: 9013, staff_id: 'TEST0013', name: 'Test Colleague Three', department: 'Test Kitchen', position: 'Test Chef', avatar_url: null },
];

const NO_CAN = { edit: false, delete: false, approve: false, reject: false, security_approve: false, security_reject: false };

const STEPS: Record<string, { key: string; state: string; by: string | null }[]> = {
  hod_pending: [
    { key: 'hod', state: 'now', by: null },
    { key: 'hr', state: 'waiting', by: null },
    { key: 'security', state: 'waiting', by: null },
  ],
  hr_pending: [
    { key: 'hod', state: 'done', by: 'Test Hod' },
    { key: 'hr', state: 'now', by: null },
    { key: 'security', state: 'waiting', by: null },
  ],
  approved: [
    { key: 'hod', state: 'done', by: 'Test Hod' },
    { key: 'hr', state: 'done', by: 'Test Hr Hod' },
    { key: 'security', state: 'now', by: null },
  ],
  rejected: [
    { key: 'hod', state: 'rejected', by: 'Test Hod' },
    { key: 'hr', state: 'waiting', by: null },
    { key: 'security', state: 'waiting', by: null },
  ],
};

/** A pass as the API sends it. Pass a `stage` and the steps follow; pass anything else to override a field. */
export function rawPass(overrides: RawPass = {}): RawPass {
  const stage = (overrides.stage as string | undefined) ?? 'hod_pending';
  const id = (overrides.id as number | undefined) ?? 101;
  const waitingForHod = stage === 'hod_pending';
  return {
    id,
    number: `EPID/${id}`,
    person: EMPLOYEE_PERSON,
    created_by_name: 'Test Employee',
    departure_date: '2026-11-24',
    return_date: '2026-11-26',
    destination: 'Test Atoll',
    transfer_mode: 'Boat',
    leave_type: 'Annual Leave',
    stage,
    steps: STEPS[stage] ?? STEPS.hod_pending,
    reject_reason: stage === 'rejected' ? 'Short-staffed' : null,
    rejected_at_step: stage === 'rejected' ? 'hod' : null,
    qr_value: String(id),
    can: { ...NO_CAN, edit: waitingForHod, delete: waitingForHod },
    created_at: '2026-11-20T09:00:00+05:00',
    updated_at: '2026-11-20T09:00:00+05:00',
    ...overrides,
  };
}

export interface ExitPassPortal {
  passes: RawPass[];
  /** What `GET /exit-passes/form` says is the person's open pass. */
  openPass: RawPass | null;
  today: string;
  colleagues: typeof COLLEAGUES;
  /** The next id a create hands out. */
  nextId: number;
  /** How many passes one page holds. */
  pageSize: number;
  /** People an on-behalf request skips, by staff ID, with the reason. */
  skip: Record<string, string>;
}

function matches(pass: RawPass, query: FakeRequest['query']): boolean {
  const q = typeof query.q === 'string' ? query.q.toLowerCase() : '';
  if (q && !`${pass.person.name} ${pass.person.staff_id} ${pass.destination} ${pass.number}`.toLowerCase().includes(q)) return false;
  if (typeof query.stage === 'string' && pass.stage !== query.stage) return false;
  if (typeof query.leave_type === 'string' && pass.leave_type !== query.leave_type) return false;
  if (typeof query.from === 'string' && pass.departure_date < query.from) return false;
  if (typeof query.to === 'string' && pass.departure_date > query.to) return false;
  return true;
}

/** Installs the routes. A later route of the same pattern (a test's own) replaces the stand-in's. */
export function installExitPassRoutes(server: FakeServer, initial: Partial<ExitPassPortal> = {}): ExitPassPortal {
  const portal: ExitPassPortal = {
    passes: [],
    openPass: null,
    today: TODAY,
    colleagues: COLLEAGUES,
    nextId: 200,
    pageSize: 25,
    skip: {},
    ...initial,
  };

  server.get('/exit-passes/form', () =>
    ok({
      leave_types: [
        { value: 'Annual Leave', label: 'Annual Leave' },
        { value: 'Off Day', label: 'Off Day' },
        { value: 'R&R', label: 'R&R' },
        { value: 'Emergency', label: 'Emergency Leave' },
        { value: 'Business Leave', label: 'Business Trip' },
        { value: 'Other Leave', label: 'Other' },
      ],
      transfer_modes: [
        { value: 'Boat', label: 'Boat' },
        { value: 'Seaplane/Domestic', label: 'Seaplane / Domestic' },
      ],
      open_pass: portal.openPass,
      can_create_for_others: true,
      today: portal.today,
    }),
  );

  server.get('/exit-passes/colleagues', (req) => {
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase() : '';
    return ok(portal.colleagues.filter((person) => !q || `${person.name} ${person.staff_id}`.toLowerCase().includes(q)));
  });

  server.get('/exit-passes', (req) => {
    const rows = portal.passes.filter((pass) => matches(pass, req.query));
    const start = typeof req.query.cursor === 'string' ? Number(req.query.cursor) : 0;
    const slice = rows.slice(start, start + portal.pageSize);
    const next = start + portal.pageSize < rows.length ? String(start + portal.pageSize) : null;
    return page(slice, next);
  });

  server.get('/exit-passes/:id', (req) => {
    const pass = [...portal.passes, ...(portal.openPass ? [portal.openPass] : [])].find((row) => String(row.id) === req.params.id);
    return pass ? ok(pass) : notFound();
  });

  server.post(
    '/exit-passes',
    (req) => {
      const body = req.body as RawPass;
      if (portal.openPass && !body.for_staff_id) {
        return conflict('open_pass_exists', 'You already have a pass waiting for your HOD.');
      }
      if (typeof body.destination !== 'string' || body.destination.trim() === '') {
        return validationFailed({ destination: ['The destination field is required.'] });
      }
      const made = rawPass({
        id: portal.nextId++,
        departure_date: body.departure_date,
        return_date: body.return_date,
        destination: body.destination,
        transfer_mode: body.transfer_mode,
        leave_type: body.leave_type,
      });
      portal.passes.unshift(made);
      return created(made);
    },
    { idempotency: 'required' },
  );

  server.patch('/exit-passes/:id', (req) => {
    const pass = portal.passes.find((row) => String(row.id) === req.params.id) ?? (portal.openPass && String(portal.openPass.id) === req.params.id ? portal.openPass : null);
    if (!pass) return notFound();
    Object.assign(pass, req.body as RawPass);
    return ok(pass);
  });

  server.delete(
    '/exit-passes/:id',
    (req) => {
      const index = portal.passes.findIndex((row) => String(row.id) === req.params.id);
      if (index < 0) return notFound();
      portal.passes.splice(index, 1);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.post(
    '/exit-passes/on-behalf',
    (req) => {
      const body = req.body as RawPass;
      const made: RawPass[] = [];
      const skipped: { staff_id: string; reason: string }[] = [];
      for (const staffId of body.staff_ids as string[]) {
        const reason = portal.skip[staffId];
        if (reason) {
          skipped.push({ staff_id: staffId, reason });
          continue;
        }
        const person = portal.colleagues.find((candidate) => candidate.staff_id === staffId) ?? COLLEAGUES[0];
        made.push(
          rawPass({
            id: portal.nextId++,
            person,
            stage: 'hr_pending',
            created_by_name: 'Test Hod',
            departure_date: body.departure_date,
            return_date: body.return_date,
            destination: body.destination,
            transfer_mode: body.transfer_mode,
            leave_type: body.leave_type,
          }),
        );
      }
      return ok({ created: made, skipped }, {}, made.length > 0 ? 201 : 200);
    },
    { idempotency: 'required' },
  );

  return portal;
}
