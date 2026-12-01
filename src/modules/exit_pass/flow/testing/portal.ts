/**
 * A stand-in for the approvals and gate endpoints of the portal (wave B plan 3.1, task B-BE-02), for tests only. It keeps the
 * three approval queues, the passes ready for the gate and today's departures in memory, and answers as the real routes do: the
 * same JSON, `meta.counts.pending` always unfiltered, `meta.filters.departments` on every first page (one list, or one per
 * status), `meta.summary`, the eight verify results, and 409 for a decision the server refuses. Everything here is made up: the
 * people and the places belong to nobody.
 *
 * The routes must be registered BEFORE part 1's stand-in, whose `GET /exit-passes/:id` would otherwise answer `approvals`,
 * `security` and `counts` as if they were pass ids: `openFlow` does that.
 */
import type { ReactElement } from 'react';

import { conflict, createFakeServer, ok, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

import { openScreen, type OpenOptions, type Opened } from '../../testing/open';
import { rawPass, type RawPass } from '../../testing/portal';

export const HOD_PERSON = { id: 9002, staff_id: 'TEST0002', name: 'Test Hod', department: 'Test Kitchen', position: 'Test Head', avatar_url: null };

/** Made-up travellers of three departments. */
export const TRAVELLERS = [
  { id: 9021, staff_id: 'TEST0021', name: 'Test Cook One', department: 'Test Kitchen', position: 'Test Cook', avatar_url: null },
  { id: 9022, staff_id: 'TEST0022', name: 'Test Waiter Two', department: 'Test Restaurant', position: 'Test Waiter', avatar_url: null },
  { id: 9023, staff_id: 'TEST0023', name: 'Test Porter Three', department: 'Test Front Office', position: 'Test Porter', avatar_url: null },
  { id: 9024, staff_id: 'TEST0024', name: 'Test Baker Four', department: 'Test Kitchen', position: 'Test Baker', avatar_url: null },
];

const NO_CAN = { edit: false, delete: false, approve: false, reject: false, security_approve: false, security_reject: false };

/** A pass an approver can act on. */
export function pendingPass(id: number, overrides: RawPass = {}): RawPass {
  return rawPass({
    id,
    person: TRAVELLERS[(id - 1) % TRAVELLERS.length],
    can: { ...NO_CAN, approve: true, reject: true },
    ...overrides,
  });
}

/** A pass that is approved for today and ready for the gate. */
export function readyPass(id: number, overrides: RawPass = {}): RawPass {
  return rawPass({
    id,
    stage: 'approved',
    person: TRAVELLERS[(id - 1) % TRAVELLERS.length],
    can: { ...NO_CAN, security_approve: true, security_reject: true },
    ...overrides,
  });
}

export type VerifyAnswer = { result: string; message: string; pass: RawPass | null };

export interface FlowPortal {
  /** What `GET /exit-passes/{id}` knows: part 1's stand-in reads this very array, so a decision shows in the detail. */
  passes: RawPass[];
  pending: RawPass[];
  approved: RawPass[];
  rejected: RawPass[];
  /** The passes ready for the gate. */
  gate: RawPass[];
  /** Everyone leaving today. */
  today: RawPass[];
  /** `meta.filters.departments`. */
  departments: string[];
  /**
   * `meta.filters.departments` for one status, as the real server sends it (the departments of the caller's queue for that
   * status only). A status not named here answers `departments`.
   */
  departmentsByStatus?: Partial<Record<'pending' | 'approved' | 'rejected', string[]>>;
  /** The verify answers by pass id; a pass of `gate` or `today` has a default one. */
  verify: Record<number, VerifyAnswer>;
  /** The answer of the next approve or reject (a 409, say); null for the normal one. */
  decideReply: FakeReply | null;
  /** The answer of the next security approve or reject. */
  gateReply: FakeReply | null;
  /** How many passes one approvals page holds. */
  pageSize: number;
}

function matchesFilters(pass: RawPass, query: FakeRequest['query']): boolean {
  const departments = query.department;
  if (departments !== undefined) {
    const wanted = Array.isArray(departments) ? departments : [departments];
    if (!wanted.includes(pass.person.department)) return false;
  }
  if (typeof query.transfer_mode === 'string' && pass.transfer_mode !== query.transfer_mode) return false;
  if (typeof query.leave_type === 'string' && pass.leave_type !== query.leave_type) return false;
  if (typeof query.departure_date === 'string' && pass.departure_date !== query.departure_date) return false;
  if (typeof query.return_date === 'string' && pass.return_date !== query.return_date) return false;
  const q = typeof query.q === 'string' ? query.q.toLowerCase() : '';
  if (q && !`${pass.person.name} ${pass.person.staff_id} ${pass.number}`.toLowerCase().includes(q)) return false;
  return true;
}

function summaryOf(today: RawPass[]) {
  const count = (...stages: string[]) => today.filter((pass) => stages.includes(pass.stage)).length;
  return { ready: count('approved'), cleared: count('cleared'), stopped: count('gate_rejected'), waiting: count('hod_pending', 'hr_pending') };
}

function defaultVerify(portal: FlowPortal, id: number): VerifyAnswer {
  const known = [...portal.today, ...portal.gate].find((pass) => pass.id === id);
  if (!known) return { result: 'not_found', message: "We couldn't find an exit pass with that number.", pass: null };
  return { result: known.stage === 'approved' ? 'ready' : 'already_cleared', message: '', pass: known };
}

function findEverywhere(portal: FlowPortal, id: number): RawPass | undefined {
  return [...portal.passes, ...portal.pending, ...portal.approved, ...portal.rejected, ...portal.gate, ...portal.today].find((pass) => pass.id === id);
}

/** Installs the routes. Call it before part 1's `installExitPassRoutes` (`openFlow` does). */
export function installFlowRoutes(server: FakeServer, initial: Partial<FlowPortal> = {}): FlowPortal {
  const portal: FlowPortal = {
    passes: [],
    pending: [],
    approved: [],
    rejected: [],
    gate: [],
    today: [],
    departments: ['Test Kitchen'],
    verify: {},
    decideReply: null,
    gateReply: null,
    pageSize: 25,
    ...initial,
  };

  server.get('/exit-passes/approvals', (req) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
    const source = status === 'approved' ? portal.approved : status === 'rejected' ? portal.rejected : portal.pending;
    const rows = source.filter((pass) => matchesFilters(pass, req.query));
    const start = typeof req.query.cursor === 'string' ? Number(req.query.cursor) : 0;
    const slice = rows.slice(start, start + portal.pageSize);
    const next = start + portal.pageSize < rows.length ? String(start + portal.pageSize) : null;
    const meta: Record<string, unknown> = { next_cursor: next, has_more: next !== null, counts: { pending: portal.pending.length } };
    if (start === 0) {
      const byStatus = portal.departmentsByStatus?.[status as 'pending' | 'approved' | 'rejected'];
      meta.filters = { departments: byStatus ?? portal.departments };
    }
    return ok(slice, meta);
  });

  const decide = (kind: 'approve' | 'reject') => (req: FakeRequest) => {
    if (portal.decideReply) return portal.decideReply;
    const id = Number(req.params.id);
    const index = portal.pending.findIndex((pass) => pass.id === id);
    if (index < 0) return conflict('not_pending', 'This pass is no longer waiting for you.', 'stale');
    const [pass] = portal.pending.splice(index, 1);
    const decided =
      kind === 'approve'
        ? { ...pass, stage: 'hr_pending', can: { ...NO_CAN } }
        : { ...pass, stage: 'rejected', can: { ...NO_CAN }, reject_reason: (req.body as { reason?: string } | null)?.reason ?? null, rejected_at_step: 'hod' };
    (kind === 'approve' ? portal.approved : portal.rejected).unshift(decided);
    const at = portal.passes.findIndex((row) => row.id === id);
    if (at >= 0) portal.passes[at] = decided;
    return ok(decided);
  };
  server.post('/exit-passes/:id/approve', decide('approve'), { idempotency: 'required' });
  server.post('/exit-passes/:id/reject', decide('reject'), { idempotency: 'required' });

  server.get('/exit-passes/security', () => ok(portal.gate, { next_cursor: null, has_more: false }));
  server.get('/exit-passes/departures/today', () => ok(portal.today, { next_cursor: null, has_more: false, summary: summaryOf(portal.today) }));
  server.get('/exit-passes/counts', () => ok({ approvals_pending: portal.pending.length, mine_open: 0, gate_ready: portal.gate.length }));

  server.get('/exit-passes/:id/verify', (req) => {
    const id = Number(req.params.id);
    return ok(portal.verify[id] ?? defaultVerify(portal, id));
  });

  const gateAct = (stage: 'cleared' | 'gate_rejected') => (req: FakeRequest) => {
    if (portal.gateReply) return portal.gateReply;
    const id = Number(req.params.id);
    const pass = findEverywhere(portal, id);
    if (!pass) return conflict('not_ready', 'This pass is not ready for the gate.', 'conflict');
    const updated = {
      ...pass,
      stage,
      can: { ...NO_CAN },
      reject_reason: stage === 'gate_rejected' ? ((req.body as { reason?: string } | null)?.reason ?? null) : null,
    };
    portal.gate = portal.gate.filter((row) => row.id !== id);
    portal.today = portal.today.map((row) => (row.id === id ? updated : row));
    // In place: part 1's stand-in holds this same array.
    const at = portal.passes.findIndex((row) => row.id === id);
    if (at >= 0) portal.passes[at] = updated;
    return ok(updated);
  };
  server.post('/exit-passes/:id/security/approve', gateAct('cleared'), { idempotency: 'required' });
  server.post('/exit-passes/:id/security/reject', gateAct('gate_rejected'), { idempotency: 'required' });

  return portal;
}

export interface OpenFlowOptions extends Omit<OpenOptions, 'server' | 'portal'> {
  flow?: Partial<FlowPortal>;
}

export interface OpenedFlow extends Opened {
  flow: FlowPortal;
}

/** Opens a screen against both stand-ins: this one first (so that `approvals` is not read as a pass id), then part 1's. */
export async function openFlow(screen: ReactElement, options: OpenFlowOptions = {}): Promise<OpenedFlow> {
  const { flow: initial, ...rest } = options;
  const server = createFakeServer();
  const flow = installFlowRoutes(server, initial);
  // Part 1's detail route reads the same list of passes, so that a pass opened from a queue is found.
  const known = [...flow.passes, ...flow.pending, ...flow.approved, ...flow.rejected, ...flow.gate, ...flow.today];
  const unique = known.filter((pass, index) => known.findIndex((other) => other.id === pass.id) === index);
  flow.passes = unique;
  const opened = await openScreen(screen, { ...rest, server, portal: { passes: flow.passes } });
  return { ...opened, flow };
}
