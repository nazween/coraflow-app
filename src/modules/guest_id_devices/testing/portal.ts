/**
 * A stand-in for the Admin endpoints of the Guest ID devices (wave D 5.7, task D-BE-08), for tests only. It keeps a few devices
 * in memory and answers as the real routes do: pending first, the same 409 reasons, 404 for an unknown id. Every person, phone
 * and department is made up.
 */
import { conflict, notFound, ok, type FakeServer } from '@/testing';

export interface RawDevice {
  id: number;
  device_name: string;
  status: 'pending' | 'approved' | 'rejected' | 'revoked';
  email_verified: boolean;
  created_at: string | null;
  approved_at: string | null;
  last_used_at: string | null;
  user: { id: number; staff_id: string; name: string; department: string | null; role: string | null } | null;
  approved_by: { id: number; name: string } | null;
}

/** A made-up device. `n` makes the id, the name and the owner. */
export function device(n: number, overrides: Partial<RawDevice> = {}): RawDevice {
  return {
    id: n,
    device_name: `Test Phone ${n}`,
    status: 'pending',
    email_verified: true,
    created_at: '2026-11-20T09:30:00+05:00',
    approved_at: null,
    last_used_at: null,
    user: { id: 100 + n, staff_id: `TEST${String(7000 + n)}`, name: `Test Owner ${String(n).padStart(2, '0')}`, department: 'Test Kitchen', role: 'HOD' },
    approved_by: null,
    ...overrides,
  };
}

const ORDER: Record<RawDevice['status'], number> = { pending: 0, approved: 1, rejected: 2, revoked: 3 };

export interface DevicePortal {
  rows: RawDevice[];
  /** Ids of the devices the portal should treat as already handled by another Admin: the next action answers 409. */
  racing: Set<number>;
}

/** Puts the four Admin routes on the fake server and returns the state they read, which a test may change at any time. */
export function installDeviceRoutes(server: FakeServer, rows: RawDevice[]): DevicePortal {
  const portal: DevicePortal = { rows: rows.map((row) => ({ ...row })), racing: new Set() };

  server.get('/admin/guest-id/devices', () => ok([...portal.rows].sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.id - a.id)));

  const act = (id: number, allowed: RawDevice['status'], conflictReason: string, conflictMessage: string, apply: (row: RawDevice) => void) => {
    const row = portal.rows.find((item) => item.id === id);
    if (!row) return notFound("We couldn't find that device.");
    if (portal.racing.has(id)) {
      // Another Admin got there first.
      portal.racing.delete(id);
      row.status = allowed === 'pending' ? 'rejected' : 'revoked';
      return conflict(conflictReason, conflictMessage);
    }
    if (row.status !== allowed) return conflict(conflictReason, conflictMessage);
    apply(row);
    return ok(row);
  };

  server.post(
    '/admin/guest-id/devices/:id/approve',
    (request) => {
      const row = portal.rows.find((item) => item.id === Number(request.params.id));
      if (row && row.status === 'pending' && !row.email_verified) {
        return conflict('email_not_verified', 'The owner has not verified the e-mail code yet.');
      }
      return act(Number(request.params.id), 'pending', 'not_pending', 'This device is not waiting for approval.', (item) => {
        item.status = 'approved';
        item.approved_at = '2026-11-23T10:00:00+05:00';
        item.approved_by = { id: 9001, name: 'Test Admin' };
      });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/admin/guest-id/devices/:id/reject',
    (request) =>
      act(Number(request.params.id), 'pending', 'not_pending', 'This device is not waiting for approval.', (item) => {
        item.status = 'rejected';
      }),
    { idempotency: 'required' },
  );

  server.post(
    '/admin/guest-id/devices/:id/revoke',
    (request) =>
      act(Number(request.params.id), 'approved', 'not_approved', 'Only an approved device can be revoked.', (item) => {
        item.status = 'revoked';
      }),
    { idempotency: 'required' },
  );

  return portal;
}
