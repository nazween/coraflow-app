/**
 * A stand-in for the buggy endpoints of the portal (wave B plan 3.7, task B-BE-12), for tests only. It keeps a list of requests in
 * memory and answers as the real routes do: the same JSON, 201 for a create, 409 `active_request_exists` while the department has an
 * open request, 409 `in_progress` for a cancel of a request being worked on, `meta.counts` over the person's scope, and
 * `assignees` in the detail of a manager. Everything here is made up: the people, the places and the numbers belong to nobody.
 */
import { conflict, created, notFound, ok, type FakeRequest, type FakeServer } from '@/testing';

export type RawRequest = Record<string, any>;

export const EMPLOYEE_PERSON = {
  id: 9004,
  staff_id: 'TEST0004',
  name: 'Test Employee',
  department: 'Test Kitchen',
  position: 'Test Cook',
  avatar_url: null,
};

export const OTHER_PERSON = {
  id: 9031,
  staff_id: 'TEST0031',
  name: 'Test Waiter',
  department: 'Test Restaurant',
  position: 'Test Waiter',
  avatar_url: null,
};

export const GARDENERS = [
  { id: 9021, staff_id: 'TEST0021', name: 'Test Gardener One', department: 'Gardening & Maintenance', position: 'Test Gardener', avatar_url: null },
  { id: 9022, staff_id: 'TEST0022', name: 'Test Gardener Two', department: 'Gardening & Maintenance', position: 'Test Driver', avatar_url: null },
  { id: 9023, staff_id: 'TEST0023', name: 'Test Gardener Three', department: 'Gardening & Maintenance', position: 'Test Mechanic', avatar_url: null },
];

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
const PRIORITY_LABELS: Record<string, string> = { low: 'Low', normal: 'Normal', urgent: 'Urgent' };

const OPEN = ['pending', 'assigned', 'in_progress'];

/** A request as the API sends it. Pass a `status` and the labels, `is_open` and `can.cancel` follow; pass anything else to override a field. */
export function rawRequest(overrides: RawRequest = {}): RawRequest {
  const status = (overrides.status as string | undefined) ?? 'pending';
  const priority = (overrides.priority as string | undefined) ?? 'normal';
  const id = (overrides.id as number | undefined) ?? 301;
  return {
    id,
    requester: EMPLOYEE_PERSON,
    department: 'Test Kitchen',
    location: 'Test Villa 4',
    reason: `Test reason ${id}: the buggy needs a lift to the kitchen`,
    priority,
    priority_label: PRIORITY_LABELS[priority] ?? priority,
    status,
    status_label: STATUS_LABELS[status] ?? status,
    assigned_to: null,
    notes: null,
    completed_at: null,
    created_at: '2026-11-20T09:00:00+05:00',
    is_open: OPEN.includes(status),
    can: { cancel: status === 'pending' || status === 'assigned', manage: false },
    ...overrides,
  };
}

export interface BuggyPortal {
  requests: RawRequest[];
  /** The people a manager may assign a request to. */
  assignees: typeof GARDENERS;
  /** The signed-in person is a manager: every request is theirs to see, the detail has `assignees` and `can.manage`. */
  manager: boolean;
  /** The next id a create hands out. */
  nextId: number;
  /** How many requests one page holds. */
  pageSize: number;
}

function openOf(portal: BuggyPortal, department: string | null): RawRequest | undefined {
  return department === null ? undefined : portal.requests.find((request) => request.department === department && request.is_open);
}

/** The people the signed-in person may see: everyone's requests for a manager, their own otherwise. */
function scopeOf(portal: BuggyPortal, req: FakeRequest): RawRequest[] {
  if (portal.manager) return portal.requests;
  return portal.requests.filter((request) => request.requester.id === req.user?.me.user.id);
}

function viewed(portal: BuggyPortal, request: RawRequest, withAssignees = false): RawRequest {
  const shown = portal.manager ? { ...request, can: { ...request.can, manage: true } } : request;
  return withAssignees && portal.manager ? { ...shown, assignees: portal.assignees } : shown;
}

function find(portal: BuggyPortal, req: FakeRequest): RawRequest | undefined {
  const id = Number(req.params.id);
  return scopeOf(portal, req).find((request) => request.id === id);
}

function set(request: RawRequest, status: string): void {
  request.status = status;
  request.status_label = STATUS_LABELS[status] ?? status;
  request.is_open = OPEN.includes(status);
  request.can = { ...request.can, cancel: status === 'pending' || status === 'assigned' };
}

/** Installs the routes. A later route of the same pattern (a test's own) replaces the stand-in's. */
export function installBuggyRoutes(server: FakeServer, initial: Partial<BuggyPortal> = {}): BuggyPortal {
  const portal: BuggyPortal = { requests: [], assignees: GARDENERS, manager: false, nextId: 400, pageSize: 25, ...initial };

  server.get('/buggy-requests', (req) => {
    const scope = scopeOf(portal, req);
    const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const counts = {
      all: scope.length,
      pending: scope.filter((request) => request.status === 'pending').length,
      assigned: scope.filter((request) => request.status === 'assigned').length,
      in_progress: scope.filter((request) => request.status === 'in_progress').length,
      completed: scope.filter((request) => request.status === 'completed').length,
      cancelled: scope.filter((request) => request.status === 'cancelled').length,
    };
    const rows = scope.filter((request) => status === null || request.status === status);
    const limit = typeof req.query.limit === 'string' ? Math.min(Number(req.query.limit) || portal.pageSize, portal.pageSize) : portal.pageSize;
    const offset = typeof req.query.cursor === 'string' ? Number(req.query.cursor) : 0;
    const slice = rows.slice(offset, offset + limit);
    const next = offset + limit < rows.length ? String(offset + limit) : null;
    // The counts ride in meta beside the cursor, and ignore the status filter.
    return ok(slice.map((request) => viewed(portal, request)), { next_cursor: next, has_more: next !== null, counts });
  });

  server.get('/buggy-requests/:id', (req) => {
    const request = find(portal, req);
    return request ? ok(viewed(portal, request, true)) : notFound();
  });

  server.post(
    '/buggy-requests',
    (req) => {
      const body = (req.body ?? {}) as { location?: string; reason: string; priority: string };
      const me = req.user?.me.user;
      if (openOf(portal, me?.department ?? null)) {
        return conflict('active_request_exists', 'Your department already has an active buggy request. Please wait for it to be completed or cancelled before submitting a new one.');
      }
      const request = rawRequest({
        id: portal.nextId++,
        requester: me
          ? { id: me.id, staff_id: me.staff_id, name: me.name, department: me.department, position: me.position, avatar_url: null }
          : EMPLOYEE_PERSON,
        department: me?.department ?? null,
        location: body.location ?? null,
        reason: body.reason,
        priority: body.priority,
        status: 'pending',
      });
      portal.requests.unshift(request);
      return created(viewed(portal, request));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/buggy-requests/:id/cancel',
    (req) => {
      const request = find(portal, req);
      if (!request) return notFound();
      if (request.status !== 'pending' && request.status !== 'assigned') {
        return conflict('in_progress', 'This request is already being worked on.');
      }
      set(request, 'cancelled');
      return ok(viewed(portal, request));
    },
    { idempotency: 'required' },
  );

  server.patch(
    '/buggy-requests/:id',
    (req) => {
      const request = find(portal, req);
      if (!request) return notFound();
      const body = (req.body ?? {}) as { status: string; assigned_to?: number; notes?: string };
      const department = request.department as string | null;
      const other = portal.requests.find((row) => row.id !== request.id && row.department === department && row.is_open);
      if (OPEN.includes(body.status) && other) {
        return conflict('active_request_exists', 'That department already has another active request.');
      }
      set(request, body.status);
      if (body.status === 'completed' && !request.completed_at) request.completed_at = '2026-11-21T10:30:00+05:00';
      if (body.assigned_to !== undefined) {
        request.assigned_to = portal.assignees.find((person) => person.id === body.assigned_to) ?? request.assigned_to;
      }
      if (body.notes !== undefined) request.notes = body.notes;
      return ok(viewed(portal, request));
    },
    { idempotency: 'required' },
  );

  return portal;
}
