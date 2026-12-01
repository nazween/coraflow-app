/**
 * The Wave B part of the fake portal: one small in-memory store per module (exit pass, gate pass, trips, events, activities, tasks,
 * buggy, calendar), answering the shapes of wave-B.md section 3, on top of `createFakeServer` from `src/testing`.
 *
 *   const wave = installWaveB(server);             // routes + seed data; `wave.exitPass.passes` and so on are the stores
 *   wave.inbox.counts = { 'exit_pass.pending': 3 } // what GET /inbox/counts says (otherwise it is counted from the stores)
 *
 * The server decides per viewer, as the portal does: a record's `can` flags, who sees which list, which id is a 404. Everything here
 * is made up (TEST0001 style people). It lives beside the tests, not in a module, because it knows all eight modules at once.
 *
 * A file inside `__tests__` is also run by Jest as a test, so this one ends with a short self-test that runs only when Jest runs this
 * very file; when another test imports it, the self-test is not registered.
 */
import type { Me } from '@/lib/auth';
import {
  conflict,
  created,
  createFakeServer,
  forbidden,
  meFixture,
  noContent,
  notFound,
  ok,
  validationFailed,
  type FakeReply,
  type FakeRequest,
  type FakeServer,
  type RoleName,
} from '@/testing';

export type Raw = Record<string, any>;

// ---------------------------------------------------------------------------------------------------------
// Dates (Maldives time is a fixed +05:00; every date is relative to the real clock so the tests never go stale)
// ---------------------------------------------------------------------------------------------------------

const MVT_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;

/** The Maldives calendar day `days` from today, `YYYY-MM-DD`. */
export function ymd(days = 0): string {
  return new Date(Date.now() + MVT_MS + days * DAY_MS).toISOString().slice(0, 10);
}

/** A datetime with the +05:00 offset on the day `days` from today. */
export function iso(days: number, hhmm = '10:00'): string {
  return `${ymd(days)}T${hhmm}:00+05:00`;
}

// ---------------------------------------------------------------------------------------------------------
// People: the six fixture roles plus the extra personas the Wave B rules need
// ---------------------------------------------------------------------------------------------------------

export type Persona = RoleName | 'purchasing' | 'maintenance' | 'hrApprover';

/**
 * Capabilities every signed-in person holds for Wave B (wave-B.md section 3: `access` and `menu` for everyone), and the baseline of
 * the shell. `buggy.access` is everybody's too (the portal's BuggyCapabilities always grants it: a person sees their own requests);
 * only the launcher tile `buggy.menu` is withheld from a person without the buggy flags or department.
 */
const EVERYONE = [
  'me.access', 'notification.access', 'notification.menu',
  'exit_pass.access', 'exit_pass.menu', 'exit_pass.create',
  'trip.access', 'trip.menu',
  'event.access', 'event.menu',
  'activity.access', 'activity.menu',
  'task.access', 'task.menu', 'task.create',
  'buggy.access',
  'calendar.access', 'calendar.menu',
];

// trip.manage_list and trip.create are Roles::passesHrhod (HOD, Admin, Super Admin): every HOD holds them, not only the HR HOD.
const HOD_EXTRAS = ['exit_pass.create_for_others', 'exit_pass.approve', 'event.create', 'activity.manage', 'trip.manage_list', 'trip.create'];
const HR_EXTRAS = [...HOD_EXTRAS, 'calendar.manage'];
const GATE_APPROVER = ['gate_pass.access', 'gate_pass.menu', 'gate_pass.create', 'gate_pass.approvals', 'gate_pass.approve'];
const BUGGY_MANAGER = ['buggy.access', 'buggy.menu', 'buggy.manage'];

/**
 * The capability sets of wave-B.md section 3 for each person. They are written out from the plan's rules, not read from the
 * harness fixtures (which are samples): Admin has everything, an HOD the approvals, the event and activity gates and the trip
 * history, manage and create gates (Roles::passesHrhod), an HR HOD also the calendar gate, Security the gate and the trip desk, and the shared `sysadmin` account is role Admin.
 */
export function waveBCaps(who: Persona): string[] {
  switch (who) {
    case 'admin':
    case 'sysadmin':
      return [
        ...EVERYONE, ...HR_EXTRAS,
        'exit_pass.security', ...(who === 'sysadmin' ? ['exit_pass.view_all'] : []),
        'gate_pass.access', 'gate_pass.menu', 'gate_pass.create', 'gate_pass.approvals',
        'trip.security',
        'buggy.access', 'buggy.menu', 'buggy.request', 'buggy.manage',
      ];
    case 'hrHod':
      return [...EVERYONE, ...HR_EXTRAS];
    case 'hrApprover':
      // An HR HOD who is also the purchasing approver of the gate passes.
      return [...EVERYONE, ...HR_EXTRAS, ...GATE_APPROVER];
    case 'hod':
      return [...EVERYONE, ...HOD_EXTRAS];
    case 'security':
      return [
        ...EVERYONE, 'exit_pass.security', 'trip.security',
        'gate_pass.access', 'gate_pass.menu', 'gate_pass.create', 'gate_pass.approvals', 'gate_pass.approve',
      ];
    case 'purchasing':
      return [...EVERYONE, ...GATE_APPROVER];
    case 'maintenance':
      return [...EVERYONE, ...BUGGY_MANAGER];
    case 'employee':
    default:
      return [...EVERYONE];
  }
}

/** The `Me` of a persona. The extra personas are made up the same way as the fixture people. */
export function personaMe(who: Persona): Me {
  if (who === 'purchasing') {
    return meFixture('employee', { user: { id: 9007, staff_id: 'TEST0007', name: 'Test Purchasing', department: 'Test Purchasing', position: 'Test Buyer' }, capabilities: waveBCaps(who) });
  }
  if (who === 'maintenance') {
    return meFixture('employee', { user: { id: 9008, staff_id: 'TEST0008', name: 'Test Maintenance', department: 'Gardening & Maintenance', position: 'Test Foreman' }, capabilities: waveBCaps(who) });
  }
  if (who === 'hrApprover') {
    return meFixture('hrHod', { user: { id: 9009, staff_id: 'TEST0009', name: 'Test Hr Approver' }, capabilities: waveBCaps(who) });
  }
  return meFixture(who, { capabilities: waveBCaps(who) });
}

/** A person as the API sends one (`{id, staff_id, name, department, position, avatar_url}`). */
export function person(staffId: string, name: string, department: string | null = 'Test Kitchen', position: string | null = 'Test Cook'): Raw {
  const n = Number(staffId.replace(/\D/g, ''));
  return { id: 9000 + n, staff_id: staffId, name, department, position, avatar_url: null };
}

export const PEOPLE = {
  admin: person('TEST0001', 'Test Admin', 'Test Operations', 'Test Manager'),
  hod: person('TEST0002', 'Test Hod', 'Test Kitchen', 'Test Head'),
  hrHod: person('TEST0003', 'Test Hr Hod', 'Human Resources', 'Test HR Head'),
  employee: person('TEST0004', 'Test Employee', 'Test Kitchen', 'Test Cook'),
  security: person('TEST0005', 'Test Gate', 'Security', 'Test Guard'),
  sysadmin: person('TEST0006', 'Test Sysadmin', 'Test Operations', 'Test System Account'),
  purchasing: person('TEST0007', 'Test Purchasing', 'Test Purchasing', 'Test Buyer'),
  maintenance: person('TEST0008', 'Test Maintenance', 'Gardening & Maintenance', 'Test Foreman'),
  colleague1: person('TEST0011', 'Test Colleague One'),
  colleague2: person('TEST0012', 'Test Colleague Two'),
  colleague3: person('TEST0013', 'Test Colleague Three', 'Test Housekeeping', 'Test Attendant'),
  finance: person('TEST0014', 'Test Finance', 'Test Finance', 'Test Accountant'),
};

// ---------------------------------------------------------------------------------------------------------
// The viewer: what the portal knows about whoever sends the request
// ---------------------------------------------------------------------------------------------------------

interface Viewer {
  id: number;
  staffId: string;
  name: string;
  role: string;
  department: string | null;
  admin: boolean;
  hrHod: boolean;
  hod: boolean;
  security: boolean;
  sysadmin: boolean;
  gateAdmin: boolean;
  person: Raw;
}

function viewerOf(req: FakeRequest): Viewer {
  const user = req.user?.me.user;
  if (!user) throw new Error('fakeWaveB: no signed-in person');
  const role = user.role ?? '';
  const admin = role === 'Admin';
  return {
    id: user.id,
    staffId: user.staff_id.toUpperCase(),
    name: user.name,
    role,
    department: user.department ?? null,
    admin,
    hod: role === 'HOD',
    hrHod: role === 'HOD' && user.department === 'Human Resources',
    security: role === 'Security',
    sysadmin: user.staff_id.toUpperCase() === 'TEST0006',
    gateAdmin: false,
    person: { id: user.id, staff_id: user.staff_id, name: user.name, department: user.department ?? null, position: user.position ?? null, avatar_url: null },
  };
}

const cursorOf = (req: FakeRequest): number => (typeof req.query.cursor === 'string' ? Number(req.query.cursor) || 0 : 0);
const str = (value: unknown): string => (typeof value === 'string' ? value : Array.isArray(value) ? String(value[0] ?? '') : '');
const idOf = (req: FakeRequest): number => Number(req.params.id);

/** A cursor page of `rows` (the cursor is an offset) with extra `meta` keys. */
function pageReply(rows: readonly Raw[], req: FakeRequest, size = 25, extra: Raw = {}): FakeReply {
  const start = cursorOf(req);
  const slice = rows.slice(start, start + size);
  const next = start + size < rows.length ? String(start + size) : null;
  return ok(slice, { next_cursor: next, has_more: next !== null, ...extra });
}

const body = (req: FakeRequest): Raw => (typeof req.body === 'object' && req.body !== null ? (req.body as Raw) : {});

function fresh<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

// ---------------------------------------------------------------------------------------------------------
// Exit pass
// ---------------------------------------------------------------------------------------------------------

type Stage = 'hod_pending' | 'hr_pending' | 'approved' | 'cleared' | 'rejected' | 'gate_rejected';

const ROUTE: Record<Stage, [string, string, string][]> = {
  hod_pending: [['hod', 'now', ''], ['hr', 'waiting', ''], ['security', 'waiting', '']],
  hr_pending: [['hod', 'done', 'Test Hod'], ['hr', 'now', ''], ['security', 'waiting', '']],
  approved: [['hod', 'done', 'Test Hod'], ['hr', 'done', 'Test Hr Hod'], ['security', 'now', '']],
  cleared: [['hod', 'done', 'Test Hod'], ['hr', 'done', 'Test Hr Hod'], ['security', 'done', 'Test Gate']],
  rejected: [['hod', 'rejected', 'Test Hod'], ['hr', 'waiting', ''], ['security', 'waiting', '']],
  gate_rejected: [['hod', 'done', 'Test Hod'], ['hr', 'done', 'Test Hr Hod'], ['security', 'rejected', 'Test Gate']],
};

export interface PassSeed {
  id: number;
  stage: Stage;
  owner?: Raw;
  departure?: number;
  returns?: number;
  destination?: string;
}

/** One exit pass as the store keeps it (the `can` flags are added per viewer when it is sent). */
export function makePass(seed: PassSeed): Raw {
  const owner = seed.owner ?? PEOPLE.employee;
  return {
    id: seed.id,
    number: `EPID/${seed.id}`,
    person: owner,
    created_by_name: owner.name,
    departure_date: ymd(seed.departure ?? 3),
    return_date: ymd(seed.returns ?? (seed.departure ?? 3) + 2),
    destination: seed.destination ?? 'Test Atoll',
    transfer_mode: 'Boat',
    leave_type: 'Annual Leave',
    stage: seed.stage,
    reject_reason: seed.stage === 'rejected' ? 'Short-staffed' : seed.stage === 'gate_rejected' ? 'Wrong person' : null,
    rejected_at_step: seed.stage === 'rejected' ? 'hod' : seed.stage === 'gate_rejected' ? 'security' : null,
    qr_value: String(seed.id),
    created_at: iso(-1, '09:00'),
    updated_at: iso(-1, '09:00'),
  };
}

export interface ExitPassStore {
  passes: Raw[];
  nextId: number;
}

function exitPassCan(v: Viewer, pass: Raw): Raw {
  const own = pass.person.staff_id.toUpperCase() === v.staffId;
  const waitingHod = pass.stage === 'hod_pending';
  const waitingHr = pass.stage === 'hr_pending';
  const sameDept = v.hod && v.department === pass.person.department;
  const approve = !own && ((waitingHod && (sameDept || v.admin)) || (waitingHr && (v.hrHod || v.admin)));
  const gate = (v.security || v.admin) && pass.stage === 'approved' && pass.departure_date === ymd(0);
  return {
    edit: (own || v.admin) && waitingHod,
    delete: (own && waitingHod) || approve,
    approve,
    reject: approve,
    security_approve: gate,
    security_reject: gate,
  };
}

function exitPassSeen(v: Viewer, pass: Raw): boolean {
  const own = pass.person.staff_id.toUpperCase() === v.staffId;
  if (own || v.admin || v.hrHod || v.sysadmin) return true;
  if (v.hod && v.department === pass.person.department) return true;
  return v.security && ['approved', 'cleared', 'gate_rejected'].includes(pass.stage);
}

function exitPassOut(v: Viewer, pass: Raw): Raw {
  return { ...pass, steps: ROUTE[pass.stage as Stage].map(([key, state, by]) => ({ key, state, by: by === '' ? null : by })), can: exitPassCan(v, pass) };
}

function installExitPass(server: FakeServer, store: ExitPassStore): void {
  const out = (req: FakeRequest, pass: Raw) => exitPassOut(viewerOf(req), pass);
  const find = (req: FakeRequest) => store.passes.find((p) => p.id === idOf(req));

  server.get('/exit-passes/form', (req) => {
    const v = viewerOf(req);
    const open = store.passes.find((p) => p.person.staff_id.toUpperCase() === v.staffId && p.stage === 'hod_pending');
    return ok({
      leave_types: [
        { value: 'Annual Leave', label: 'Annual Leave' },
        { value: 'Off Day', label: 'Off Day' },
        { value: 'R&R', label: 'R&R' },
        { value: 'Emergency', label: 'Emergency Leave' },
        { value: 'Business Leave', label: 'Business Trip' },
        { value: 'Other Leave', label: 'Other' },
      ],
      transfer_modes: [{ value: 'Boat', label: 'Boat' }, { value: 'Seaplane/Domestic', label: 'Seaplane / Domestic' }],
      open_pass: open ? out(req, open) : null,
      can_create_for_others: v.hod || v.admin,
      today: ymd(0),
    });
  });

  server.get('/exit-passes/colleagues', () => ok([PEOPLE.colleague1, PEOPLE.colleague2]));

  server.get('/exit-passes/counts', (req) => {
    const v = viewerOf(req);
    const mine = store.passes.filter((p) => p.person.staff_id.toUpperCase() === v.staffId && ['hod_pending', 'hr_pending'].includes(p.stage)).length;
    const pending = store.passes.filter((p) => exitPassCan(v, p).approve).length;
    const gate = v.security || v.admin ? store.passes.filter((p) => p.stage === 'approved' && p.departure_date === ymd(0)).length : 0;
    return ok({ approvals_pending: pending, mine_open: mine, gate_ready: gate });
  });

  server.get('/exit-passes/approvals', (req) => {
    const v = viewerOf(req);
    const status = str(req.query.status) || 'pending';
    const scoped = store.passes.filter((p) => exitPassSeen(v, p) && (v.admin || v.hrHod || v.department === p.person.department));
    const rows = scoped.filter((p) => {
      if (status === 'pending') return exitPassCan(v, p).approve;
      if (status === 'approved') return ['hr_pending', 'approved', 'cleared'].includes(p.stage);
      return p.stage === 'rejected';
    });
    const pending = store.passes.filter((p) => exitPassCan(v, p).approve).length;
    const departments = [...new Set(scoped.map((p) => p.person.department as string))];
    return pageReply(rows.map((p) => out(req, p)), req, 25, { counts: { pending }, filters: { departments } });
  });

  server.get('/exit-passes/security', (req) => {
    const v = viewerOf(req);
    if (!v.security && !v.admin) return forbidden();
    return pageReply(store.passes.filter((p) => p.stage === 'approved' && p.departure_date === ymd(0)).map((p) => out(req, p)), req);
  });

  server.get('/exit-passes/departures/today', (req) => {
    const v = viewerOf(req);
    if (!v.security && !v.admin) return forbidden();
    const today = store.passes.filter((p) => p.departure_date === ymd(0));
    const count = (stages: string[]) => today.filter((p) => stages.includes(p.stage)).length;
    const summary = { ready: count(['approved']), cleared: count(['cleared']), stopped: count(['gate_rejected']), waiting: count(['hod_pending', 'hr_pending']) };
    return pageReply(today.map((p) => out(req, p)), req, 25, { summary });
  });

  server.get('/exit-passes', (req) => {
    const v = viewerOf(req);
    const scope = str(req.query.scope) || 'mine';
    if (scope === 'all' && !v.sysadmin) return forbidden();
    const rows = scope === 'all' ? store.passes : store.passes.filter((p) => p.person.staff_id.toUpperCase() === v.staffId);
    return pageReply(rows.map((p) => out(req, p)), req);
  });

  server.get('/exit-passes/:id/verify', (req) => {
    const pass = find(req);
    if (!pass) return ok({ result: 'not_found', message: 'No such pass.', pass: null });
    const result =
      pass.stage === 'approved' ? (pass.departure_date === ymd(0) ? 'ready' : 'not_today')
      : pass.stage === 'cleared' ? 'already_cleared'
      : pass.stage === 'rejected' ? 'rejected'
      : pass.stage === 'gate_rejected' ? 'gate_rejected'
      : 'approval_pending';
    return ok({ result, message: '', pass: out(req, pass) });
  });

  server.get('/exit-passes/:id', (req) => {
    const pass = find(req);
    if (!pass || !exitPassSeen(viewerOf(req), pass)) return notFound();
    return ok(out(req, pass));
  });

  const decide = (req: FakeRequest, check: (v: Viewer, pass: Raw) => boolean, apply: (pass: Raw, v: Viewer, input: Raw) => void, reasonRequired = false): FakeReply => {
    const v = viewerOf(req);
    const pass = find(req);
    if (!pass || !exitPassSeen(v, pass)) return notFound();
    if (!check(v, pass)) return conflict('not_pending', 'That pass is not waiting for you any more.', 'stale');
    const input = body(req);
    if (reasonRequired && str(input.reason).trim() === '') return validationFailed({ reason: ['Please give a reason.'] });
    apply(pass, v, input);
    pass.updated_at = iso(0, '09:30');
    return ok(out(req, pass));
  };

  server.post('/exit-passes/:id/approve', (req) =>
    decide(req, (v, p) => exitPassCan(v, p).approve, (p) => {
      p.stage = p.stage === 'hod_pending' && p.person.department !== 'Human Resources' ? 'hr_pending' : 'approved';
    }),
  { idempotency: 'required' });

  server.post('/exit-passes/:id/reject', (req) =>
    decide(req, (v, p) => exitPassCan(v, p).reject, (p, _v, input) => {
      p.rejected_at_step = p.stage === 'hr_pending' ? 'hr' : 'hod';
      p.stage = 'rejected';
      p.reject_reason = str(input.reason);
    }, true),
  { idempotency: 'required' });

  server.post('/exit-passes/:id/security/approve', (req) =>
    decide(req, (v, p) => exitPassCan(v, p).security_approve, (p) => {
      p.stage = 'cleared';
    }),
  { idempotency: 'required' });

  server.post('/exit-passes/:id/security/reject', (req) =>
    decide(req, (v, p) => exitPassCan(v, p).security_reject, (p, _v, input) => {
      p.stage = 'gate_rejected';
      p.reject_reason = `By Security: ${str(input.reason)}`;
      p.rejected_at_step = 'security';
    }, true),
  { idempotency: 'required' });

  server.post('/exit-passes/on-behalf', (req) => {
    const input = body(req);
    const made = (input.staff_ids as string[]).map((staffId) => {
      const owner = Object.values(PEOPLE).find((p) => p.staff_id === staffId) ?? PEOPLE.colleague1;
      const pass = makePass({ id: store.nextId++, stage: 'hr_pending', owner });
      Object.assign(pass, { departure_date: input.departure_date, return_date: input.return_date, destination: input.destination, transfer_mode: input.transfer_mode, leave_type: input.leave_type });
      store.passes.unshift(pass);
      return out(req, pass);
    });
    return created({ created: made, skipped: [] });
  }, { idempotency: 'required' });

  server.post('/exit-passes', (req) => {
    const v = viewerOf(req);
    const input = body(req);
    if (store.passes.some((p) => p.person.staff_id.toUpperCase() === v.staffId && p.stage === 'hod_pending')) {
      return conflict('open_pass_exists', 'You already have a pass waiting for your HOD.');
    }
    if (str(input.destination).trim() === '') return validationFailed({ destination: ['The destination field is required.'] });
    const pass = makePass({ id: store.nextId++, stage: 'hod_pending', owner: v.person });
    Object.assign(pass, { departure_date: input.departure_date, return_date: input.return_date, destination: input.destination, transfer_mode: input.transfer_mode, leave_type: input.leave_type });
    store.passes.unshift(pass);
    return created(out(req, pass));
  }, { idempotency: 'required' });

  server.patch('/exit-passes/:id', (req) => {
    const pass = find(req);
    if (!pass) return notFound();
    Object.assign(pass, body(req));
    return ok(out(req, pass));
  }, { idempotency: 'required' });

  server.delete('/exit-passes/:id', (req) => {
    const index = store.passes.findIndex((p) => p.id === idOf(req));
    if (index < 0) return notFound();
    store.passes.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });
}

// ---------------------------------------------------------------------------------------------------------
// Gate pass
// ---------------------------------------------------------------------------------------------------------

type GateStage = 'purchasing' | 'finance' | 'security' | 'receiver_pending' | 'rejected';

export interface GatePassStore {
  passes: Raw[];
  nextId: number;
  /** Staff IDs of the approvers of the first two steps; the third step is role Security. */
  approvers: { purchasing: string[]; finance: string[] };
}

export function makeGatePass(id: number, stage: GateStage = 'purchasing'): Raw {
  return {
    id,
    number: `GP-${String(id).padStart(4, '0')}`,
    date: ymd(0),
    reference: { type: 'PO Number', value: `PO-${id}` },
    prepared_by: { staff_id: PEOPLE.employee.staff_id, name: PEOPLE.employee.name, department: PEOPLE.employee.department },
    supplier: { business_name: 'Test Supplier Ltd', contact: '+0 000 0000', contact_person: 'Test Contact' },
    total_packages: 2,
    status: stage === 'rejected' ? 'Rejected' : stage === 'receiver_pending' ? 'Approved' : 'Pending Approval',
    stage,
    rejection_reason: stage === 'rejected' ? 'Not needed' : null,
    items: [
      { id: id * 10 + 1, serial_number: null, description: 'Test crate of tiles', quantity: 2, unit: 'box', reason: 'Repair', estimated_return_date: null },
    ],
    receiver: null,
    items_received: null,
    created_at: iso(-1, '08:00'),
  };
}

function gateStepOf(v: Viewer, store: GatePassStore, pass: Raw): string | null {
  if (pass.stage === 'purchasing' && store.approvers.purchasing.includes(v.staffId)) return 'purchasing';
  if (pass.stage === 'finance' && store.approvers.finance.includes(v.staffId)) return 'finance';
  if (pass.stage === 'security' && v.security) return 'security';
  return null;
}

function gatePassOut(v: Viewer, store: GatePassStore, pass: Raw, row = false): Raw {
  const step = gateStepOf(v, store, pass);
  const order = ['purchasing', 'finance', 'security'];
  const at = order.indexOf(pass.stage);
  const steps = [
    { key: 'prepared', label: 'Prepared', state: 'done', by: pass.prepared_by.name, at: pass.created_at, remarks: null },
    ...order.map((key, i) => ({
      key,
      label: key[0].toUpperCase() + key.slice(1),
      state: pass.stage === 'rejected' ? 'waiting' : at === -1 || i < at ? 'done' : i === at ? 'now' : 'waiting',
      by: null,
      at: null,
      remarks: null,
    })),
  ];
  const base: Raw = { ...pass, my_step: step, can: { approve: step !== null, reject: step !== null }, steps };
  if (!row) return base;
  const { items, steps: _steps, receiver: _receiver, items_received: _received, ...rest } = base;
  return { ...rest, items_count: (items as Raw[]).length };
}

function installGatePass(server: FakeServer, store: GatePassStore): void {
  const seesAll = (v: Viewer) => v.admin || v.security || store.approvers.purchasing.includes(v.staffId) || store.approvers.finance.includes(v.staffId);
  const mine = (v: Viewer, p: Raw) => p.prepared_by.staff_id.toUpperCase() === v.staffId;
  const find = (req: FakeRequest) => store.passes.find((p) => p.id === idOf(req));
  const visible = (v: Viewer, p: Raw) => mine(v, p) || seesAll(v);

  server.get('/gate-passes/units', () => ok(['box', 'piece', 'carton']));
  server.get('/gate-passes/counts', (req) => {
    const v = viewerOf(req);
    return ok({ approvals_pending: store.passes.filter((p) => gateStepOf(v, store, p) !== null).length });
  });
  server.get('/gate-passes/approvals', (req) => {
    const v = viewerOf(req);
    return pageReply(store.passes.filter((p) => gateStepOf(v, store, p) !== null).map((p) => gatePassOut(v, store, p, true)), req);
  });
  server.get('/gate-passes', (req) => {
    const v = viewerOf(req);
    const scope = str(req.query.scope) || 'all';
    const rows = store.passes.filter((p) => (scope === 'mine' || !seesAll(v) ? mine(v, p) : true));
    return pageReply(rows.map((p) => gatePassOut(v, store, p, true)), req);
  });
  server.get('/gate-passes/:id/qr-links', (req) => {
    const v = viewerOf(req);
    const pass = find(req);
    if (!pass || !visible(v, pass)) return notFound();
    return ok({ receiver: { url: `https://portal.example.test/gatepass/receiver/${pass.id}`, used: false }, items_received: null });
  });
  server.get('/gate-passes/:id', (req) => {
    const v = viewerOf(req);
    const pass = find(req);
    if (!pass || !visible(v, pass)) return notFound();
    return ok(gatePassOut(v, store, pass));
  });

  server.post('/gate-passes/:id/approve', (req) => {
    const v = viewerOf(req);
    const pass = find(req);
    if (!pass || !visible(v, pass)) return notFound();
    const step = gateStepOf(v, store, pass);
    if (step === null) return conflict('wrong_step', 'That pass is not waiting at your step.', 'stale');
    pass.stage = step === 'purchasing' ? 'finance' : step === 'finance' ? 'security' : 'receiver_pending';
    if (pass.stage === 'receiver_pending') pass.status = 'Approved';
    return ok(gatePassOut(v, store, pass));
  }, { idempotency: 'required' });

  server.post('/gate-passes/:id/reject', (req) => {
    const v = viewerOf(req);
    const pass = find(req);
    if (!pass || !visible(v, pass)) return notFound();
    if (gateStepOf(v, store, pass) === null) return conflict('wrong_step', 'That pass is not waiting at your step.', 'stale');
    if (str(body(req).reason).trim() === '') return validationFailed({ reason: ['Please give a reason.'] });
    pass.stage = 'rejected';
    pass.status = 'Rejected';
    pass.rejection_reason = str(body(req).reason);
    return ok(gatePassOut(v, store, pass));
  }, { idempotency: 'required' });

  server.post('/gate-passes', (req) => {
    const v = viewerOf(req);
    const input = body(req);
    const pass = makeGatePass(store.nextId++);
    pass.prepared_by = { staff_id: v.person.staff_id, name: v.person.name, department: v.person.department };
    pass.reference = { type: input.reference_type, value: input.reference_value };
    pass.supplier = { business_name: input.supplier_business_name, contact: input.supplier_contact, contact_person: input.supplier_contact_person };
    pass.total_packages = input.total_packages;
    pass.items = (input.items as Raw[]).map((item, i) => ({ id: pass.id * 10 + i, serial_number: item.serial_number ?? null, description: item.item_description, quantity: item.quantity, unit: item.unit, reason: item.reason, estimated_return_date: item.estimated_return_date ?? null }));
    store.passes.unshift(pass);
    return created(gatePassOut(v, store, pass));
  }, { idempotency: 'required' });
}

// ---------------------------------------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------------------------------------

export interface TripStore {
  trips: Raw[];
  nextId: number;
  /** Persons on each trip by staff ID, newest last. */
  guests: Record<number, Raw[]>;
  marks: Record<number, Record<string, { out: boolean; back: boolean }>>;
}

export function makeTrip(id: number, overrides: Raw = {}): Raw {
  return {
    id,
    name: `Test Trip ${id}`,
    departure_at: iso(2, '09:00'),
    return_at: iso(2, '17:00'),
    location: 'Test Sandbank',
    max_participants: 10,
    status: 'open',
    visibility: 'Public',
    department: null,
    created_by: PEOPLE.hrHod,
    departed: false,
    returned: false,
    staff: [PEOPLE.colleague1, PEOPLE.colleague2],
    ...overrides,
  };
}

function tripOut(v: Viewer, trip: Raw, withPeople = false): Raw {
  const guests = trip.third_party ?? [];
  const staff = trip.staff as Raw[];
  const count = staff.length + guests.length;
  const joined = staff.some((p) => p.staff_id.toUpperCase() === v.staffId);
  const manage = v.admin || v.hrHod || trip.created_by?.staff_id === v.staffId;
  const open = trip.status === 'open' && !trip.departed && !trip.returned;
  const seats = Math.max(0, trip.max_participants - count);
  const out: Raw = {
    id: trip.id, name: trip.name, departure_at: trip.departure_at, return_at: trip.return_at, location: trip.location,
    max_participants: trip.max_participants, participants_count: count, seats_left: seats, status: trip.status, visibility: trip.visibility,
    department: trip.department, created_by: trip.created_by, departed: trip.departed, returned: trip.returned, joined,
    can: { join: open && !joined && seats > 0, leave: open && joined, manage, roll_call: v.security || v.admin },
    ...(manage ? { public_url: `https://portal.example.test/trips/public/${trip.id}` } : {}),
  };
  if (!withPeople) return out;
  const marks = (staffId: string) => (v.security || v.admin || manage ? { present_out: false, present_back: false } : {});
  return {
    ...out,
    staff: staff.map((p) => ({ person: p, ...marks(p.staff_id) })),
    third_party: guests.map((g: Raw) => ({ ...g, ...(manage || v.security ? { contact_number: '+0 000 0001', present_out: false, present_back: false } : {}) })),
    ...(v.admin ? { activity: [{ at: iso(-1, '10:00'), text: 'Test Admin created the trip' }] } : {}),
  };
}

function installTrips(server: FakeServer, store: TripStore): void {
  const find = (req: FakeRequest) => store.trips.find((t) => t.id === idOf(req));
  const ended = (t: Raw) => t.status !== 'open' || new Date(t.return_at).getTime() < Date.now();

  server.get('/trips', (req) => {
    const v = viewerOf(req);
    const scope = str(req.query.scope) || 'upcoming';
    // The history and manage lists are Roles::passesHrhod (every HOD and Admin); the per-trip `can.manage` stays the creator,
    // the HR HOD or Admin (Trips::canBeManagedBy), as tripOut reports it.
    if (['history', 'manage'].includes(scope) && !(v.admin || v.hod)) return forbidden();
    if (scope === 'security' && !(v.security || v.admin)) return forbidden();
    const rows = store.trips.filter((t) => (scope === 'history' ? ended(t) : !ended(t)));
    return pageReply(rows.map((t) => tripOut(v, t)), req);
  });
  server.get('/trips/:id/participants', (req) => {
    const trip = find(req);
    if (!trip) return notFound();
    const guests = (trip.third_party ?? []) as Raw[];
    return ok({ staff: trip.staff.map((p: Raw) => ({ person: p })), third_party: guests.map((g) => ({ id: g.id, name: g.name, organization: g.organization ?? null })), total: trip.staff.length + guests.length, max: trip.max_participants });
  });
  server.get('/trips/:id/candidates', () => ok([PEOPLE.colleague3]));
  server.get('/trips/:id/roll-call', (req) => {
    const v = viewerOf(req);
    const trip = find(req);
    if (!trip) return notFound();
    if (!(v.security || v.admin)) return forbidden();
    const marks = store.marks[trip.id] ?? {};
    return ok({
      staff: trip.staff.map((p: Raw) => ({ person: p, present_out: marks[p.staff_id]?.out ?? false, present_back: marks[p.staff_id]?.back ?? false })),
      third_party: (trip.third_party ?? []).map((g: Raw) => ({ id: g.id, name: g.name, organization: g.organization ?? null, present_out: false, present_back: false })),
    });
  });
  server.get('/trips/:id', (req) => {
    const trip = find(req);
    return trip ? ok(tripOut(viewerOf(req), trip, true)) : notFound();
  });

  server.post('/trips/:id/join', (req) => {
    const v = viewerOf(req);
    const trip = find(req);
    if (!trip) return notFound();
    if (trip.departed) return conflict('departed', 'This trip has already left.');
    if (trip.status !== 'open') return conflict('closed', 'This trip is closed.');
    if (trip.staff.some((p: Raw) => p.staff_id.toUpperCase() === v.staffId)) return ok(tripOut(v, trip));
    if (trip.staff.length + (trip.third_party ?? []).length >= trip.max_participants) return conflict('full', 'This trip is full.');
    trip.staff.push(v.person);
    return ok(tripOut(v, trip));
  }, { idempotency: 'required' });

  server.delete('/trips/:id/join', (req) => {
    const v = viewerOf(req);
    const trip = find(req);
    if (!trip) return notFound();
    trip.staff = trip.staff.filter((p: Raw) => p.staff_id.toUpperCase() !== v.staffId);
    return ok(tripOut(v, trip));
  }, { idempotency: 'required' });

  server.post('/trips/:id/roll-call', (req) => {
    const trip = find(req);
    if (!trip) return notFound();
    const input = body(req);
    const marks = (store.marks[trip.id] ??= {});
    for (const row of (input.staff ?? []) as Raw[]) {
      marks[row.staff_id] = { out: input.mode === 'depart' ? row.present : (marks[row.staff_id]?.out ?? false), back: input.mode === 'return' ? row.present : (marks[row.staff_id]?.back ?? false) };
    }
    return ok({ staff: trip.staff.map((p: Raw) => ({ person: p, present_out: marks[p.staff_id]?.out ?? false, present_back: marks[p.staff_id]?.back ?? false })), third_party: [] });
  }, { idempotency: 'required' });

  server.post('/trips/:id/departed', (req) => {
    const trip = find(req);
    if (!trip) return notFound();
    trip.departed = true;
    return ok(tripOut(viewerOf(req), trip));
  }, { idempotency: 'required' });

  server.post('/trips/:id/returned', (req) => {
    const trip = find(req);
    if (!trip) return notFound();
    trip.returned = true;
    return ok(tripOut(viewerOf(req), trip));
  }, { idempotency: 'required' });

  server.post('/trips', (req) => {
    const input = body(req);
    const trip = makeTrip(store.nextId++, { name: input.name, departure_at: input.departure_at, return_at: input.return_at, location: input.location, max_participants: input.max_participants, visibility: input.visibility, created_by: viewerOf(req).person, staff: [] });
    store.trips.unshift(trip);
    return created({ trip: tripOut(viewerOf(req), trip, true), import: null, existed: false });
  }, { idempotency: 'required' });

  server.patch('/trips/:id', (req) => {
    const trip = find(req);
    if (!trip) return notFound();
    Object.assign(trip, body(req));
    return ok(tripOut(viewerOf(req), trip, true));
  }, { idempotency: 'required' });

  server.delete('/trips/:id', (req) => {
    const index = store.trips.findIndex((t) => t.id === idOf(req));
    if (index < 0) return notFound();
    store.trips.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });
}

// ---------------------------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------------------------

export interface EventStore {
  events: Raw[];
  nextId: number;
}

export function makeEvent(id: number, overrides: Raw = {}): Raw {
  return {
    id,
    name: `Test Event ${id}`,
    type: 'Tournament',
    description: 'A made-up event.',
    starts_at: iso(4, '18:00'),
    ends_at: iso(4, '21:00'),
    location: 'Test Hall',
    mode: 'individual',
    max_participants: 20,
    status: 'open',
    visibility: 'Public',
    created_by: PEOPLE.hrHod,
    team: null,
    members: [PEOPLE.colleague1],
    teams: [],
    ...overrides,
  };
}

function eventOut(v: Viewer, event: Raw, detail = false): Raw {
  const team = event.mode === 'team';
  const members = event.members as Raw[];
  const teamMembers = (event.teams as Raw[]).flatMap((t) => t.members.map((m: Raw) => m.person));
  const everyone = team ? teamMembers : members;
  const joined = everyone.some((p) => p.staff_id.toUpperCase() === v.staffId);
  const manage = v.admin || v.hrHod || event.created_by?.staff_id === v.staffId;
  const seats = Math.max(0, event.max_participants - everyone.length);
  const open = event.status === 'open';
  const mine = (event.teams as Raw[]).find((t) => t.members.some((m: Raw) => m.person.staff_id.toUpperCase() === v.staffId));
  const out: Raw = {
    id: event.id, name: event.name, type: event.type, description: event.description, starts_at: event.starts_at, ends_at: event.ends_at,
    location: event.location, mode: event.mode, max_participants: event.max_participants, participants_count: everyone.length, seats_left: seats,
    status: event.status, visibility: event.visibility, created_by: event.created_by, team: event.team, joined, my_team_id: mine?.id ?? null,
    can: { join: open && !joined && seats > 0, leave: open && joined, manage, broadcast: manage, delete: manage },
    ...(manage ? { public_url: `https://portal.example.test/events/public/${event.id}` } : {}),
  };
  if (detail && team) out.teams = event.teams;
  return out;
}

function installEvents(server: FakeServer, store: EventStore): void {
  const find = (req: FakeRequest) => store.events.find((e) => e.id === idOf(req));
  const over = (e: Raw) => e.status !== 'open' || new Date(e.ends_at ?? e.starts_at).getTime() < Date.now();

  server.get('/events/staff-search', () => ok([PEOPLE.colleague1, PEOPLE.colleague2, PEOPLE.colleague3]));
  server.get('/events', (req) => {
    const v = viewerOf(req);
    const scope = str(req.query.scope) || 'upcoming';
    if (scope === 'manage' && !(v.admin || v.hrHod || v.hod)) return forbidden();
    const rows = store.events.filter((e) => (scope === 'history' ? over(e) : !over(e)));
    return pageReply(rows.map((e) => eventOut(v, e)), req);
  });
  server.get('/events/:id/teams', (req) => {
    const event = find(req);
    return event ? ok(event.teams) : notFound();
  });
  server.get('/events/:id/participants', (req) => {
    const event = find(req);
    if (!event) return notFound();
    if (event.mode === 'team') return ok({ mode: 'team', teams: event.teams, total: event.teams.flatMap((t: Raw) => t.members).length });
    return ok({ mode: 'individual', participants: event.members.map((p: Raw) => ({ person: p, joined_at: iso(-1, '12:00') })), total: event.members.length });
  });
  server.get('/events/:id', (req) => {
    const event = find(req);
    return event ? ok(eventOut(viewerOf(req), event, true)) : notFound();
  });

  server.post('/events/:id/join', (req) => {
    const v = viewerOf(req);
    const event = find(req);
    if (!event) return notFound();
    if (event.mode === 'team') return conflict('team_event', 'Choose a team to join this event.');
    if (over(event)) return conflict('ended', 'This event has ended.');
    if (event.members.length >= event.max_participants) return conflict('full', 'This event is full.');
    if (!event.members.some((p: Raw) => p.staff_id.toUpperCase() === v.staffId)) event.members.push(v.person);
    return ok(eventOut(v, event));
  }, { idempotency: 'required' });

  server.delete('/events/:id/join', (req) => {
    const v = viewerOf(req);
    const event = find(req);
    if (!event) return notFound();
    event.members = event.members.filter((p: Raw) => p.staff_id.toUpperCase() !== v.staffId);
    return ok(eventOut(v, event));
  }, { idempotency: 'required' });

  server.post('/events/:id/teams/:teamId/join', (req) => {
    const v = viewerOf(req);
    const event = find(req);
    if (!event) return notFound();
    const team = (event.teams as Raw[]).find((t) => String(t.id) === req.params.teamId);
    if (!team) return notFound();
    if (team.is_full) return conflict('team_full', 'That team is full.');
    team.members.push({ person: v.person, role: 'member' });
    team.member_count += 1;
    team.is_full = team.member_count >= team.capacity;
    return ok(eventOut(v, event, true));
  }, { idempotency: 'required' });

  server.post('/events/:id/broadcast', () => ok({ queued: true, invites_created: 0, whatsapp_sent: 0, emails_queued: 0 }), { idempotency: 'required' });
  server.patch('/events/:id/capacity', (req) => {
    const event = find(req);
    if (!event) return notFound();
    event.max_participants = body(req).max_participants;
    return ok(eventOut(viewerOf(req), event));
  }, { idempotency: 'required' });
  server.post('/events', (req) => {
    const input = body(req);
    const event = makeEvent(store.nextId++, { name: input.name, starts_at: input.starts_at, ends_at: input.ends_at ?? null, location: input.location ?? null, max_participants: input.max_participants, mode: input.mode ?? 'individual', created_by: viewerOf(req).person, members: [] });
    store.events.unshift(event);
    return created(eventOut(viewerOf(req), event, true));
  }, { idempotency: 'required' });
  server.patch('/events/:id', (req) => {
    const event = find(req);
    if (!event) return notFound();
    Object.assign(event, body(req));
    return ok(eventOut(viewerOf(req), event, true));
  }, { idempotency: 'required' });
  server.delete('/events/:id', (req) => {
    const index = store.events.findIndex((e) => e.id === idOf(req));
    if (index < 0) return notFound();
    store.events.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });
}

export function makeTeam(id: number, number: number, members: Raw[], capacity = 4): Raw {
  return {
    id,
    number,
    name: `Team ${number}`,
    leader: members[0] ?? null,
    members: members.map((person, i) => ({ person, role: i === 0 ? 'leader' : 'member' })),
    member_count: members.length,
    capacity,
    is_full: members.length >= capacity,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------------------------------------

export interface ActivityStore {
  activities: Raw[];
  nextId: number;
  /** Attendance rows by activity id. */
  attendance: Record<number, Raw[]>;
  nextParticipantId: number;
}

export function makeActivity(id: number, overrides: Raw = {}): Raw {
  return {
    id,
    title: `Test Activity ${id}`,
    description: 'A made-up activity.',
    location: 'Test Beach',
    is_all_day: false,
    start_at: iso(0, '09:00'),
    end_at: iso(0, '10:00'),
    track_attendance: true,
    created_by: PEOPLE.hrHod,
    ...overrides,
  };
}

const EMPLOYEES = [
  { id: 501, name: 'Test Attendee One', email: null },
  { id: 502, name: 'Test Attendee Two', email: null },
];

function activityOut(v: Viewer, activity: Raw, store: ActivityStore): Raw {
  const manage = v.admin || v.hod;
  return { ...activity, participants_count: (store.attendance[activity.id] ?? []).length, can: { manage, mark_attendance: manage } };
}

function installActivities(server: FakeServer, store: ActivityStore): void {
  const find = (req: FakeRequest) => store.activities.find((a) => a.id === idOf(req));
  const day = (a: Raw) => String(a.start_at).slice(0, 10);

  server.get('/activities/today', (req) => ok(store.activities.filter((a) => day(a) === ymd(0)).map((a) => activityOut(viewerOf(req), a, store))));
  server.get('/activities/attendee-search', (req) => {
    const q = str(req.query.q).toLowerCase();
    return ok(EMPLOYEES.filter((e) => !q || e.name.toLowerCase().includes(q)));
  });
  server.get('/activities/import/template', () => ok('title,date'));
  server.get('/activities', (req) => {
    const v = viewerOf(req);
    const from = str(req.query.from);
    const to = str(req.query.to);
    if (from && to) return ok(store.activities.filter((a) => day(a) >= from && day(a) <= to).map((a) => activityOut(v, a, store)));
    const scope = str(req.query.scope) || 'upcoming';
    const rows = store.activities.filter((a) => (scope === 'past' ? day(a) < ymd(0) : day(a) >= ymd(0)));
    return pageReply(rows.map((a) => activityOut(v, a, store)), req);
  });
  server.get('/activities/:id/participants', (req) => {
    const activity = find(req);
    if (!activity) return notFound();
    if (!activity.track_attendance) return conflict('attendance_off', 'Attendance is not tracked for this activity.');
    return ok(store.attendance[activity.id] ?? []);
  });
  server.get('/activities/:id', (req) => {
    const activity = find(req);
    return activity ? ok(activityOut(viewerOf(req), activity, store)) : notFound();
  });

  server.post('/activities/:id/participants', (req) => {
    const v = viewerOf(req);
    const activity = find(req);
    if (!activity) return notFound();
    const employee = EMPLOYEES.find((e) => e.id === body(req).employee_id);
    if (!employee) return validationFailed({ employee_id: ['That person could not be found.'] });
    const rows = (store.attendance[activity.id] ??= []);
    const existing = rows.find((r) => r.employee.id === employee.id);
    if (existing) return ok(existing);
    const row = { id: store.nextParticipantId++, employee, joined_at: iso(0, '09:05'), marked_by: v.id };
    rows.push(row);
    return created(row);
  }, { idempotency: 'required' });

  server.delete('/activities/:id/participants/:participantId', (req) => {
    const rows = store.attendance[idOf(req)] ?? [];
    const index = rows.findIndex((r) => String(r.id) === req.params.participantId);
    if (index < 0) return notFound();
    rows.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });

  server.post('/activities/:id/move', (req) => {
    const activity = find(req);
    if (!activity) return notFound();
    Object.assign(activity, { start_at: body(req).start, end_at: body(req).end ?? null, is_all_day: body(req).all_day });
    return ok(activityOut(viewerOf(req), activity, store));
  }, { idempotency: 'required' });

  server.post('/activities/import', () => ok({ imported: true, failures: [] }), { idempotency: 'required' });

  server.post('/activities', (req) => {
    const input = body(req);
    const activity = makeActivity(store.nextId++, {
      title: input.title,
      is_all_day: input.is_all_day === true,
      start_at: `${input.date}T${input.start_time ?? '09:00'}:00+05:00`,
      end_at: input.end_time ? `${input.date}T${input.end_time}:00+05:00` : null,
      location: input.location ?? null,
      track_attendance: input.track_attendance === true,
      created_by: viewerOf(req).person,
    });
    store.activities.push(activity);
    return created(activityOut(viewerOf(req), activity, store));
  }, { idempotency: 'required' });

  server.patch('/activities/:id', (req) => {
    const activity = find(req);
    if (!activity) return notFound();
    const input = body(req);
    Object.assign(activity, { title: input.title ?? activity.title, location: input.location ?? activity.location, track_attendance: input.track_attendance ?? activity.track_attendance });
    return ok(activityOut(viewerOf(req), activity, store));
  }, { idempotency: 'required' });

  server.delete('/activities/:id', (req) => {
    const index = store.activities.findIndex((a) => a.id === idOf(req));
    if (index < 0) return notFound();
    store.activities.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });
}

// ---------------------------------------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------------------------------------

const CLOSED = ['Completed', 'Canceled', 'Cancelled'];

export interface TaskStore {
  tasks: Raw[];
  comments: Record<number, Raw[]>;
  nextId: number;
  nextCommentId: number;
}

export function makeTask(id: number, overrides: Raw = {}): Raw {
  return {
    id,
    title: `Test Task ${id}`,
    priority: 'Normal',
    status: 'Pending',
    start_date: ymd(-1),
    due_date: ymd(3),
    assigned_to: PEOPLE.employee,
    assigned_by: PEOPLE.hod,
    is_audit: false,
    notes: 'A made-up note.',
    photos: [],
    ...overrides,
  };
}

function taskCan(v: Viewer, task: Raw): Raw {
  const assignee = task.assigned_to.staff_id.toUpperCase() === v.staffId;
  const assigner = task.assigned_by?.staff_id?.toUpperCase() === v.staffId;
  const involved = assignee || assigner;
  return { view: involved, comment: involved, status: involved, edit: assigner, delete: assigner };
}

function taskOut(v: Viewer, store: TaskStore, task: Raw, detail = false): Raw {
  const out: Raw = { ...task, overdue: !CLOSED.includes(task.status) && task.due_date < ymd(0), can: taskCan(v, task) };
  if (!detail) {
    delete out.notes;
    delete out.photos;
    return out;
  }
  return { ...out, comments_count: (store.comments[task.id] ?? []).length };
}

function installTasks(server: FakeServer, store: TaskStore): void {
  const find = (req: FakeRequest) => store.tasks.find((t) => t.id === idOf(req));
  const involved = (v: Viewer, t: Raw) => taskCan(v, t).view;

  server.get('/tasks/counts', (req) => {
    const v = viewerOf(req);
    const open = (t: Raw) => !CLOSED.includes(t.status);
    return ok({
      to_me_open: store.tasks.filter((t) => open(t) && t.assigned_to.staff_id.toUpperCase() === v.staffId).length,
      by_me_open: store.tasks.filter((t) => open(t) && t.assigned_by?.staff_id?.toUpperCase() === v.staffId).length,
    });
  });
  server.get('/tasks/assignees', () => ok([PEOPLE.colleague1, PEOPLE.hod]));
  server.get('/tasks', (req) => {
    const v = viewerOf(req);
    const scope = str(req.query.scope) || 'to_me';
    const q = str(req.query.q).toLowerCase();
    const rows = store.tasks.filter((t) => {
      const closed = CLOSED.includes(t.status);
      if (q && !t.title.toLowerCase().includes(q)) return false;
      if (scope === 'history') return closed && involved(v, t);
      if (closed) return false;
      return scope === 'by_me' ? t.assigned_by?.staff_id?.toUpperCase() === v.staffId : t.assigned_to.staff_id.toUpperCase() === v.staffId;
    });
    return pageReply(rows.map((t) => taskOut(v, store, t)), req);
  });
  server.get('/tasks/:id/comments', (req) => {
    const v = viewerOf(req);
    const task = find(req);
    if (!task || !involved(v, task)) return notFound();
    return ok((store.comments[task.id] ?? []).map((c) => ({ ...c, mine: c.author.staff_id.toUpperCase() === v.staffId })));
  });
  server.get('/tasks/:id', (req) => {
    const v = viewerOf(req);
    const task = find(req);
    if (!task || !involved(v, task)) return notFound();
    return ok(taskOut(v, store, task, true));
  });

  server.post('/tasks/:id/comments', (req) => {
    const v = viewerOf(req);
    const task = find(req);
    if (!task || !involved(v, task)) return notFound();
    const comment = { id: store.nextCommentId++, body: str(body(req).body), author: v.person, created_at: iso(0, '09:00') };
    (store.comments[task.id] ??= []).push(comment);
    return created({ ...comment, mine: true });
  }, { idempotency: 'required' });

  server.delete('/tasks/:id/comments/:commentId', (req) => {
    const rows = store.comments[idOf(req)] ?? [];
    const index = rows.findIndex((c) => String(c.id) === req.params.commentId);
    if (index < 0) return notFound();
    rows.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });

  server.patch('/tasks/:id/status', (req) => {
    const v = viewerOf(req);
    const task = find(req);
    if (!task || !involved(v, task)) return notFound();
    task.status = str(body(req).status);
    return ok(taskOut(v, store, task));
  }, { idempotency: 'required' });

  server.patch('/tasks/:id', (req) => {
    const v = viewerOf(req);
    const task = find(req);
    if (!task || !involved(v, task)) return notFound();
    const input = body(req);
    for (const key of ['title', 'priority', 'start_date', 'due_date', 'status', 'notes']) if (key in input) task[key] = input[key];
    return ok(taskOut(v, store, task, true));
  }, { idempotency: 'required' });

  server.post('/tasks', (req) => {
    const v = viewerOf(req);
    const input = body(req);
    const assignee = Object.values(PEOPLE).find((p) => p.staff_id === input.assign_to) ?? PEOPLE.colleague1;
    const task = makeTask(store.nextId++, { title: input.title, priority: input.priority, start_date: input.start_date, due_date: input.due_date, notes: input.notes ?? null, assigned_to: assignee, assigned_by: v.person });
    store.tasks.unshift(task);
    return created(taskOut(v, store, task, true));
  }, { idempotency: 'required' });

  server.delete('/tasks/:id', (req) => {
    const index = store.tasks.findIndex((t) => t.id === idOf(req));
    if (index < 0) return notFound();
    store.tasks.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });
}

// ---------------------------------------------------------------------------------------------------------
// Buggy maintenance
// ---------------------------------------------------------------------------------------------------------

export interface BuggyStore {
  requests: Raw[];
  nextId: number;
}

export function makeBuggyRequest(id: number, status = 'pending', overrides: Raw = {}): Raw {
  return {
    id,
    requester: PEOPLE.employee,
    department: PEOPLE.employee.department,
    location: 'Test Jetty',
    reason: 'Guests waiting with luggage',
    priority: 'normal',
    status,
    assigned_to: null,
    notes: null,
    completed_at: status === 'completed' ? iso(-1, '12:00') : null,
    created_at: iso(0, '08:00'),
    ...overrides,
  };
}

const STATUS_LABELS: Record<string, string> = { pending: 'Pending', assigned: 'Assigned', in_progress: 'In Progress', completed: 'Completed', cancelled: 'Cancelled' };

function buggyManager(v: Viewer): boolean {
  return v.admin || v.department === 'Gardening & Maintenance';
}

function buggyOut(v: Viewer, request: Raw, detail = false): Raw {
  const open = ['pending', 'assigned', 'in_progress'].includes(request.status);
  const manage = buggyManager(v);
  const own = request.requester.staff_id.toUpperCase() === v.staffId;
  const out = {
    ...request,
    status_label: STATUS_LABELS[request.status] ?? request.status,
    priority_label: request.priority[0].toUpperCase() + request.priority.slice(1),
    is_open: open,
    can: { cancel: (own || manage) && ['pending', 'assigned'].includes(request.status), manage },
  };
  return detail && manage ? { ...out, assignees: [PEOPLE.maintenance] } : out;
}

function installBuggy(server: FakeServer, store: BuggyStore): void {
  const find = (req: FakeRequest) => store.requests.find((r) => r.id === idOf(req));
  const seen = (v: Viewer, r: Raw) => buggyManager(v) || r.requester.staff_id.toUpperCase() === v.staffId;

  server.get('/buggy-requests/counts', (req) => {
    const v = viewerOf(req);
    return ok({ open_for_me: buggyManager(v) ? store.requests.filter((r) => r.status === 'pending').length : 0 });
  });
  server.get('/buggy-requests', (req) => {
    const v = viewerOf(req);
    const status = str(req.query.status);
    const scoped = store.requests.filter((r) => seen(v, r));
    const count = (s: string) => scoped.filter((r) => r.status === s).length;
    const counts = { all: scoped.length, pending: count('pending'), assigned: count('assigned'), in_progress: count('in_progress'), completed: count('completed'), cancelled: count('cancelled') };
    const rows = scoped.filter((r) => !status || status === 'all' || r.status === status);
    return pageReply(rows.map((r) => buggyOut(v, r)), req, 25, { counts });
  });
  server.get('/buggy-requests/:id', (req) => {
    const v = viewerOf(req);
    const request = find(req);
    if (!request || !seen(v, request)) return notFound();
    return ok(buggyOut(v, request, true));
  });

  server.post('/buggy-requests', (req) => {
    const v = viewerOf(req);
    if (store.requests.some((r) => r.department === v.department && ['pending', 'assigned', 'in_progress'].includes(r.status))) {
      return conflict('active_request_exists', 'Your department already has an open request.');
    }
    const input = body(req);
    const request = makeBuggyRequest(store.nextId++, 'pending', { requester: v.person, department: v.department, location: input.location ?? null, reason: input.reason, priority: input.priority });
    store.requests.unshift(request);
    return created(buggyOut(v, request));
  }, { idempotency: 'required' });

  server.post('/buggy-requests/:id/cancel', (req) => {
    const v = viewerOf(req);
    const request = find(req);
    if (!request || !seen(v, request)) return notFound();
    if (!['pending', 'assigned'].includes(request.status)) return conflict('in_progress', 'That request is already under way.');
    request.status = 'cancelled';
    return ok(buggyOut(v, request));
  }, { idempotency: 'required' });

  server.patch('/buggy-requests/:id', (req) => {
    const v = viewerOf(req);
    const request = find(req);
    if (!request || !buggyManager(v)) return notFound();
    const input = body(req);
    request.status = input.status;
    if (input.assigned_to) request.assigned_to = PEOPLE.maintenance;
    if (input.notes) request.notes = input.notes;
    return ok(buggyOut(v, request, true));
  }, { idempotency: 'required' });
}

// ---------------------------------------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------------------------------------

export interface CalendarStore {
  entries: Raw[];
  nextId: number;
}

export function makeEntry(id: number, overrides: Raw = {}): Raw {
  return { id, title: `Test Date ${id}`, description: 'A made-up date.', location: 'Test Hall', starts_at: iso(1, '10:00'), ends_at: iso(1, '12:00'), color: '#2A9D8F', ...overrides };
}

const calendarManager = (v: Viewer) => v.admin || v.department === 'Human Resources';

function installCalendar(server: FakeServer, store: CalendarStore): void {
  server.get('/calendar', (req) => {
    const v = viewerOf(req);
    const from = str(req.query.from);
    const to = str(req.query.to);
    const rows = store.entries.filter((e) => (!from || String(e.ends_at).slice(0, 10) >= from) && (!to || String(e.starts_at).slice(0, 10) <= to));
    return ok(rows.map((e) => ({ ...e, can: { manage: calendarManager(v) } })));
  });
  server.post('/calendar', (req) => {
    const v = viewerOf(req);
    if (!calendarManager(v)) return forbidden();
    const entry = makeEntry(store.nextId++, body(req));
    store.entries.push(entry);
    return created({ ...entry, can: { manage: true } });
  }, { idempotency: 'required' });
  server.patch('/calendar/:id', (req) => {
    const entry = store.entries.find((e) => e.id === idOf(req));
    if (!entry) return notFound();
    Object.assign(entry, body(req));
    return ok({ ...entry, can: { manage: true } });
  }, { idempotency: 'required' });
  server.delete('/calendar/:id', (req) => {
    const index = store.entries.findIndex((e) => e.id === idOf(req));
    if (index < 0) return notFound();
    store.entries.splice(index, 1);
    return noContent();
  }, { idempotency: 'required' });
}

// ---------------------------------------------------------------------------------------------------------
// The whole of Wave B
// ---------------------------------------------------------------------------------------------------------

export interface InboxState {
  /** What `GET /inbox/counts` says. When null, the counts are worked out from the stores for the person who asks. */
  counts: Record<string, number> | null;
  badge: number | null;
}

export interface WaveB {
  exitPass: ExitPassStore;
  gatePass: GatePassStore;
  trips: TripStore;
  events: EventStore;
  activities: ActivityStore;
  tasks: TaskStore;
  buggy: BuggyStore;
  calendar: CalendarStore;
  inbox: InboxState;
}

/** Ids of the seed records, so a test names them instead of counting. */
export const SEED = {
  pass: { waitingHod: 101, waitingHr: 102, readyAtGate: 103, cleared: 104, rejected: 105 },
  gatePass: { purchasing: 21, finance: 22, security: 23 },
  trip: { open: 31, full: 32, past: 33 },
  event: { individual: 41, team: 42 },
  activity: { today: 51, tomorrow: 52 },
  task: { toEmployee: 61, byEmployee: 62, closed: 63 },
  buggy: { pending: 71 },
  entry: { first: 81 },
} as const;

/** Installs every Wave B route on `server` with a small seed, and answers the stores for the test to read or change. */
export function installWaveB(server: FakeServer): WaveB {
  const exitPass: ExitPassStore = {
    nextId: 200,
    passes: [
      makePass({ id: SEED.pass.waitingHod, stage: 'hod_pending' }),
      makePass({ id: SEED.pass.waitingHr, stage: 'hr_pending', owner: PEOPLE.colleague1, departure: 4 }),
      makePass({ id: SEED.pass.readyAtGate, stage: 'approved', owner: PEOPLE.colleague2, departure: 0, returns: 2 }),
      makePass({ id: SEED.pass.cleared, stage: 'cleared', owner: PEOPLE.colleague3, departure: 0, returns: 1 }),
      makePass({ id: SEED.pass.rejected, stage: 'rejected', owner: PEOPLE.hod, departure: 5 }),
    ],
  };

  const gatePass: GatePassStore = {
    nextId: 300,
    approvers: { purchasing: [PEOPLE.purchasing.staff_id, 'TEST0009'], finance: [PEOPLE.finance.staff_id] },
    passes: [makeGatePass(SEED.gatePass.purchasing, 'purchasing'), makeGatePass(SEED.gatePass.finance, 'finance'), makeGatePass(SEED.gatePass.security, 'security')],
  };

  const trips: TripStore = {
    nextId: 400,
    guests: {},
    marks: {},
    trips: [
      makeTrip(SEED.trip.open),
      makeTrip(SEED.trip.full, { name: 'Test Full Trip', max_participants: 2 }),
      makeTrip(SEED.trip.past, { name: 'Test Past Trip', departure_at: iso(-5, '09:00'), return_at: iso(-5, '17:00'), status: 'closed' }),
    ],
  };

  const events: EventStore = {
    nextId: 500,
    events: [
      makeEvent(SEED.event.individual),
      makeEvent(SEED.event.team, {
        name: 'Test Team Event',
        mode: 'team',
        team: { count: 2, players_per_team: 3, join_mode: 'join_later' },
        teams: [makeTeam(1, 1, [PEOPLE.colleague1], 3), makeTeam(2, 2, [PEOPLE.colleague2], 3)],
      }),
    ],
  };

  const activities: ActivityStore = {
    nextId: 600,
    nextParticipantId: 700,
    attendance: {},
    activities: [
      makeActivity(SEED.activity.today),
      makeActivity(SEED.activity.tomorrow, { title: 'Test Yoga', start_at: iso(1, '07:00'), end_at: iso(1, '08:00'), track_attendance: false }),
    ],
  };

  const tasks: TaskStore = {
    nextId: 800,
    nextCommentId: 900,
    comments: {},
    tasks: [
      makeTask(SEED.task.toEmployee),
      makeTask(SEED.task.byEmployee, { title: 'Test Task By Employee', assigned_to: PEOPLE.colleague1, assigned_by: PEOPLE.employee }),
      makeTask(SEED.task.closed, { title: 'Test Closed Task', status: 'Completed' }),
    ],
  };

  const buggy: BuggyStore = { nextId: 1000, requests: [makeBuggyRequest(SEED.buggy.pending)] };
  const calendar: CalendarStore = { nextId: 1100, entries: [makeEntry(SEED.entry.first)] };
  const inbox: InboxState = { counts: null, badge: null };

  installExitPass(server, exitPass);
  installGatePass(server, gatePass);
  installTrips(server, trips);
  installEvents(server, events);
  installActivities(server, activities);
  installTasks(server, tasks);
  installBuggy(server, buggy);
  installCalendar(server, calendar);

  server.get('/inbox/counts', (req) => {
    if (inbox.counts) return ok({ counts: inbox.counts, badge: inbox.badge ?? 0, rows: [] });
    const v = viewerOf(req);
    const counts: Record<string, number> = {
      'exit_pass.pending': exitPass.passes.filter((p) => exitPassCan(v, p).approve).length,
      'gate_pass.pending': gatePass.passes.filter((p) => gateStepOf(v, gatePass, p) !== null).length,
      'task.open': tasks.tasks.filter((t) => !CLOSED.includes(t.status) && t.assigned_to.staff_id.toUpperCase() === v.staffId).length,
      'buggy.pending': buggyManager(v) ? buggy.requests.filter((r) => r.status === 'pending').length : 0,
    };
    return ok({ counts, badge: Object.values(counts).reduce((a, b) => a + b, 0), rows: [] });
  });

  return { exitPass, gatePass, trips, events, activities, tasks, buggy, calendar, inbox };
}

/** A new fake server with every Wave B route installed. */
export function createWaveBServer(): { server: FakeServer; wave: WaveB } {
  const server = createFakeServer();
  return { server, wave: installWaveB(server) };
}

export { fresh };

// ---------------------------------------------------------------------------------------------------------
// Self-test: runs only when Jest runs this very file (Jest treats every file inside __tests__ as a test file)
// ---------------------------------------------------------------------------------------------------------

/** True when Jest is running `file` itself (not a test that imports it). */
export function runsAsOwnTest(file: string): boolean {
  const path = (typeof expect !== 'undefined' ? expect.getState().testPath : '') ?? '';
  return path.replace(/\\/g, '/').endsWith(`/${file}`);
}

if (runsAsOwnTest('fakeWaveB.ts')) {
  const call = async (server: FakeServer, token: string, method: string, path: string, payload?: unknown, key?: string) => {
    const response = await server.fetch(`https://portal.example.test/api/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...(key ? { 'Idempotency-Key': key } : {}) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const text = await response.text();
    return { status: response.status, json: text === '' ? null : (JSON.parse(text) as Raw) };
  };

  describe('the fake Wave B server', () => {
    it('answers every list for the right person and answers 404 for what a person may not open', async () => {
      const { server } = createWaveBServer();
      const employee = server.issueToken('employee');
      const hod = server.issueToken('hod');

      expect((await call(server, employee, 'GET', '/exit-passes')).json?.data).toHaveLength(1);
      expect((await call(server, employee, 'GET', `/tasks/${SEED.task.toEmployee}`)).status).toBe(200);
      expect((await call(server, server.issueToken('security'), 'GET', `/tasks/${SEED.task.toEmployee}`)).status).toBe(404);
      expect((await call(server, hod, 'GET', '/exit-passes/approvals?status=pending')).json?.meta.counts.pending).toBe(1);
      expect((await call(server, employee, 'GET', '/buggy-requests')).json?.data).toHaveLength(1);
    });

    it('approves once, answers a replay from the first answer, and refuses a second approval as stale', async () => {
      const { server, wave } = createWaveBServer();
      const hod = server.issueToken('hod');
      const first = await call(server, hod, 'POST', `/exit-passes/${SEED.pass.waitingHod}/approve`, undefined, 'key-1');
      expect(first.status).toBe(200);
      expect(wave.exitPass.passes[0].stage).toBe('hr_pending');
      const replay = await call(server, hod, 'POST', `/exit-passes/${SEED.pass.waitingHod}/approve`, undefined, 'key-1');
      expect(replay.status).toBe(200);
      expect(server.applied('POST /exit-passes/:id/approve')).toHaveLength(1);
      const again = await call(server, hod, 'POST', `/exit-passes/${SEED.pass.waitingHod}/approve`, undefined, 'key-2');
      expect(again.status).toBe(409);
    });

    it('lets a trip fill up and answers 409 full for the next person', async () => {
      const { server } = createWaveBServer();
      const employee = server.issueToken('employee');
      const full = await call(server, employee, 'POST', `/trips/${SEED.trip.full}/join`, undefined, 'key-3');
      expect(full.status).toBe(409);
      expect(full.json?.error.reason).toBe('full');
      const open = await call(server, employee, 'POST', `/trips/${SEED.trip.open}/join`, undefined, 'key-4');
      expect(open.status).toBe(200);
      expect(open.json?.data.joined).toBe(true);
    });

    it('counts the inbox for the person who asks, or answers what a test sets', async () => {
      const { server, wave } = createWaveBServer();
      const hr = server.issueToken('hrHod');
      expect((await call(server, hr, 'GET', '/inbox/counts')).json?.data.counts['exit_pass.pending']).toBe(1);
      wave.inbox.counts = { 'exit_pass.pending': 3, 'task.open': 2 };
      wave.inbox.badge = 5;
      expect((await call(server, hr, 'GET', '/inbox/counts')).json?.data).toMatchObject({ counts: { 'exit_pass.pending': 3, 'task.open': 2 }, badge: 5 });
    });
  });
}
