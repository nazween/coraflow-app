/**
 * Test helpers of the Gate pass module: made-up passes (`GP-0001`, suppliers called `Test Supplier 01`, people with `TEST`
 * staff IDs), the answers of `/gate-passes` on the fake server, and the capability lists of the people who use the module.
 * Tests only; the app never imports this folder.
 *
 * The fake portal follows `docs/coraflow-native/api-v1/gate_pass.md`: the lists, the units, the counts, one pass, the two
 * public form links, create with the website's rules (a field is refused with a 422 naming `items.0.quantity`), and approve and
 * reject with the 403 and 409 refusals the real server gives.
 */
import { apiError, conflict, created, forbidden, notFound, ok, page, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

/** A person who prepares passes and may only look at the list. */
export const REQUESTER_CAPS = ['gate_pass.access', 'gate_pass.create', 'gate_pass.menu'];
/** A person who also has a step: To approve tab, Approve and Reject. */
export const APPROVER_CAPS = [...REQUESTER_CAPS, 'gate_pass.approvals', 'gate_pass.approve'];
/** A person who may open the pending list but holds no step (the flag or Admin). */
export const WATCHER_CAPS = [...REQUESTER_CAPS, 'gate_pass.approvals'];

export type Stage = 'purchasing' | 'finance' | 'security' | 'receiver_pending' | 'items_received_pending' | 'completed' | 'rejected';

export interface ItemRecord {
  id: number;
  serial_number: string | null;
  description: string;
  quantity: number;
  unit: string;
  reason: string;
  estimated_return_date: string | null;
}

export interface StepRecord {
  key: 'prepared' | 'purchasing' | 'finance' | 'security';
  label: string;
  state: 'done' | 'now' | 'waiting' | 'rejected';
  by: string | null;
  at: string | null;
  remarks: string | null;
}

export interface PassRecord {
  id: number;
  number: string;
  date: string;
  reference: { type: 'PO Number' | 'Reference Number'; value: string };
  prepared_by: { id: number | null; staff_id: string; name: string; avatar_url: string | null; department: string; position: string };
  supplier: { business_name: string; contact: string; contact_person: string };
  total_packages: number;
  status: 'Pending Approval' | 'Approved' | 'Rejected' | 'Completed';
  stage: Stage;
  rejection_reason: string | null;
  items: ItemRecord[];
  steps: StepRecord[];
  receiver: { name: string; contact: string; submitted_at: string } | null;
  items_received: { name: string; contact: string; date: string; submitted_at: string } | null;
  my_step: 'purchasing' | 'finance' | 'security' | null;
  can: { approve: boolean; reject: boolean };
  created_at: string;
}

const STEP_LABELS = { prepared: 'Prepared by', purchasing: 'Purchasing & Store', finance: 'Finance', security: 'Security' } as const;
const ORDER = ['purchasing', 'finance', 'security'] as const;

export function item(n: number, overrides: Partial<ItemRecord> = {}): ItemRecord {
  const digits = String(n).padStart(2, '0');
  return {
    id: 500 + n,
    serial_number: null,
    description: `Test Item ${digits}`,
    quantity: 2,
    unit: 'Box',
    reason: `Reason ${digits}`,
    estimated_return_date: null,
    ...overrides,
  };
}

/** The four steps for a pass that waits at `stage`: the ones before it are done, that one is "now", the rest wait. */
export function stepsFor(stage: Stage): StepRecord[] {
  const index = ORDER.indexOf(stage as (typeof ORDER)[number]);
  const finished = index === -1 ? (stage === 'rejected' ? 0 : ORDER.length) : index;
  return [
    { key: 'prepared', label: STEP_LABELS.prepared, state: 'done', by: 'Test Preparer', at: '2026-11-20T09:00:00+05:00', remarks: null },
    ...ORDER.map((key, i): StepRecord => ({
      key,
      label: STEP_LABELS[key],
      state: stage === 'rejected' ? (i === 0 ? 'rejected' : 'waiting') : i < finished ? 'done' : i === finished && index !== -1 ? 'now' : 'waiting',
      by: stage === 'rejected' ? (i === 0 ? 'Test Approver' : null) : i < finished ? `Test Approver 0${i + 1}` : null,
      at: stage === 'rejected' ? (i === 0 ? '2026-11-20T11:00:00+05:00' : null) : i < finished ? `2026-11-20T1${i + 1}:00:00+05:00` : null,
      remarks: null,
    })),
  ];
}

/** Pass number `n` (1 to 99): id 10 + n, two items, waiting at `stage` (purchasing by default). */
export function pass(n: number, overrides: Partial<PassRecord> = {}): PassRecord {
  const digits = String(n).padStart(2, '0');
  const stage = overrides.stage ?? 'purchasing';
  const status: PassRecord['status'] =
    stage === 'rejected' ? 'Rejected' : stage === 'completed' ? 'Completed' : stage === 'receiver_pending' || stage === 'items_received_pending' ? 'Approved' : 'Pending Approval';
  return {
    id: 10 + n,
    number: `GP-00${digits}`,
    date: '2026-11-20',
    reference: { type: 'PO Number', value: `PO-77${digits}` },
    prepared_by: { id: 5, staff_id: 'TEST0004', name: 'Test Preparer', avatar_url: null, department: 'Test Store', position: 'Store Keeper' },
    supplier: { business_name: `Test Supplier ${digits}`, contact: `test${digits}@example.test`, contact_person: `Test Contact ${digits}` },
    total_packages: 3,
    status,
    stage,
    rejection_reason: stage === 'rejected' ? 'Wrong items' : null,
    items: [item(1, { id: 500 + n * 10 + 1 }), item(2, { id: 500 + n * 10 + 2, quantity: 1.5, unit: 'Kg', estimated_return_date: '2026-12-15' })],
    steps: stepsFor(stage),
    receiver: stage === 'items_received_pending' || stage === 'completed' ? { name: 'Test Receiver', contact: '7000000', submitted_at: '2026-11-22T10:00:00+05:00' } : null,
    items_received:
      stage === 'completed' ? { name: 'Test Collector', contact: '7000001', date: '2026-11-24', submitted_at: '2026-11-24T10:00:00+05:00' } : null,
    my_step: null,
    can: { approve: false, reject: false },
    created_at: '2026-11-20T09:00:00+05:00',
    ...overrides,
  };
}

/** A pass at the viewer's own step, with the buttons on. */
export function pending(n: number, overrides: Partial<PassRecord> = {}): PassRecord {
  return pass(n, { my_step: 'purchasing', can: { approve: true, reject: true }, ...overrides });
}

/** One pass as a list answers it: no items, steps, receiver or items_received, and the number of items. */
export function wireRow(record: PassRecord) {
  const { items, steps: _steps, receiver: _receiver, items_received: _itemsReceived, ...rest } = record;
  return { ...rest, items_count: items.length };
}

export interface QrRecord {
  receiver: { url: string; used: boolean } | null;
  items_received: { url: string; used: boolean } | null;
}

export interface GatePassPortal {
  passes: PassRecord[];
  /** The ids of the passes that wait for this person (the To approve list and its count). */
  approvals: number[];
  /** The ids of the passes this person prepared. */
  mine: number[];
  units: string[];
  qr: Record<number, QrRecord>;
  /** Fields a create is refused with (a 422), or null to accept it. */
  createFields: Record<string, string[]> | null;
  /** A reply for every approve or reject, instead of the real behaviour. */
  decisionReply: ReturnType<typeof conflict> | null;
}

export const DEFAULT_UNITS = ['Each', 'Pcs', 'Box', 'Carton', 'Kg', 'Gram', 'Ltr', 'Ml', 'Meter', 'Roll'];

/**
 * Puts the gate pass routes on a fake server. Static paths are registered before `/gate-passes/:id`, as the real route file does.
 * Returns the state, so a test can see what the server changed and set what it answers next.
 */
export function installGatePassRoutes(
  server: FakeServer,
  passes: PassRecord[] = [],
  state: Partial<Pick<GatePassPortal, 'approvals' | 'mine' | 'qr' | 'units'>> = {},
): GatePassPortal {
  const portal: GatePassPortal = {
    passes,
    approvals: state.approvals ?? passes.filter((p) => p.can.approve).map((p) => p.id),
    mine: state.mine ?? passes.map((p) => p.id),
    units: state.units ?? [...DEFAULT_UNITS],
    qr: state.qr ?? {},
    createFields: null,
    decisionReply: null,
  };
  const find = (request: FakeRequest) => portal.passes.find((p) => String(p.id) === request.params.id);
  const rowsOf = (ids: number[] | null) => portal.passes.filter((p) => ids === null || ids.includes(p.id)).map(wireRow);

  server.get('/gate-passes/approvals', () => page(rowsOf(portal.approvals)));
  server.get('/gate-passes/counts', () => ok({ approvals_pending: portal.approvals.length }));
  server.get('/gate-passes/units', (request) => {
    const q = String(request.query.q ?? '').toLowerCase();
    return ok(portal.units.filter((unit) => q === '' || unit.toLowerCase().includes(q)));
  });
  server.get('/gate-passes', (request) => (request.query.scope === 'mine' ? page(rowsOf(portal.mine)) : page(rowsOf(null))));

  server.post(
    '/gate-passes',
    (request) => {
      const body = request.body as Record<string, unknown>;
      if (portal.createFields) return validationFailed(portal.createFields);
      const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
      const id = 100 + portal.passes.length;
      const record = pass(90 + portal.passes.length, {
        id,
        number: `GP-0${id}`,
        reference: { type: body.reference_type as PassRecord['reference']['type'], value: String(body.reference_value) },
        supplier: {
          business_name: String(body.supplier_business_name),
          contact: String(body.supplier_contact),
          contact_person: String(body.supplier_contact_person),
        },
        total_packages: Number(body.total_packages),
        items: items.map((entry, index) => ({
          id: id * 10 + index,
          serial_number: (entry.serial_number as string | undefined) ?? null,
          description: String(entry.item_description),
          quantity: Number(entry.quantity),
          unit: String(entry.unit),
          reason: String(entry.reason),
          estimated_return_date: (entry.estimated_return_date as string | undefined) ?? null,
        })),
      });
      portal.passes.unshift(record);
      portal.mine.unshift(id);
      return created(record);
    },
    { idempotency: 'required' },
  );

  server.get('/gate-passes/:id/qr-links', (request) => {
    const found = find(request);
    if (!found) return notFound("We couldn't find that gate pass.");
    return ok(portal.qr[found.id] ?? { receiver: null, items_received: null });
  });

  server.get('/gate-passes/:id', (request) => {
    const found = find(request);
    return found ? ok(found) : notFound("We couldn't find that gate pass.");
  });

  const decide = (request: FakeRequest, decision: 'approve' | 'reject') => {
    const found = find(request);
    if (!found) return notFound("We couldn't find that gate pass.");
    if (portal.decisionReply) return portal.decisionReply;
    if (!found.can.approve) return forbidden('You are not allowed to decide this gate pass.');
    const body = (request.body ?? {}) as Record<string, unknown>;
    const at = found.steps.findIndex((step) => step.state === 'now');
    if (at >= 0) {
      found.steps[at] = {
        ...found.steps[at],
        state: decision === 'approve' ? 'done' : 'rejected',
        by: 'Test Approver',
        at: '2026-11-21T10:00:00+05:00',
        remarks: decision === 'approve' ? ((body.remarks as string | undefined) ?? null) : String(body.reason ?? ''),
      };
      if (decision === 'approve' && found.steps[at + 1]) {
        found.steps[at + 1] = { ...found.steps[at + 1], state: 'now' };
        found.stage = found.steps[at + 1].key as Stage;
      }
    }
    if (decision === 'reject') {
      found.status = 'Rejected';
      found.stage = 'rejected';
      found.rejection_reason = String(body.reason ?? '');
    } else if (found.steps[at + 1] === undefined) {
      found.status = 'Approved';
      found.stage = 'receiver_pending';
    }
    found.can = { approve: false, reject: false };
    portal.approvals = portal.approvals.filter((id) => id !== found.id);
    return ok(found);
  };
  server.post('/gate-passes/:id/approve', (request) => decide(request, 'approve'), { idempotency: 'required' });
  server.post('/gate-passes/:id/reject', (request) => decide(request, 'reject'), { idempotency: 'required' });

  return portal;
}

/** A refusal as the real server gives it when the step belongs to someone else. */
export const NOT_YOUR_STEP = conflict('not_your_step', 'This gate pass is not waiting for your approval.');
export const STALE = apiError('stale', 'This gate pass changed. Please check it and try again.', 409);
