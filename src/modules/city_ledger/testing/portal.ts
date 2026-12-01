/**
 * A stand-in portal for the City Ledger tests: the seven routes of wave C plan section 10 answering from a small state the test can
 * change, with made-up people (TEST0001 style) and the numbers of the mockup (spent 51.20 of a 60.00 limit, 18.80 at the Freedom
 * Shop and 32.40 elsewhere). Tests only.
 */
import { periodBounds } from '@/features/opskit';
import { ok, validationFailed, notFound, type FakeServer } from '@/testing';

/** What the portal sends for one charge. */
export interface WireTx {
  id: number;
  posted_at: string | null;
  outlet: string | null;
  check_num: string | null;
  amount: number;
  items: string[];
}

export interface WireStaff {
  staff_id: string;
  name: string | null;
  department: string | null;
  position: string | null;
  status: string | null;
  amount: number;
  transaction_count: number;
  last_synced_at: string | null;
  limit_ratio: number | null;
}

export const CAPS_STAFF = ['city_ledger.access', 'city_ledger.menu'];
export const CAPS_ADMIN = [...CAPS_STAFF, 'city_ledger.admin'];

/** Sunday 22 November 2026, 09:40 in the Maldives: day 2 of the period "2026-12" (21 Nov to 20 Dec). */
export const NOW = Date.parse('2026-11-22T09:40:00+05:00');
export const RUNNING = '2026-12';
export const PREVIOUS = '2026-11';

export const SHOP = 'Freedom Shop';

export function tx(overrides: Partial<WireTx> & Pick<WireTx, 'id'>): WireTx {
  return {
    posted_at: '2026-11-22T09:15:00+05:00',
    outlet: SHOP,
    check_num: String(48000 + overrides.id),
    amount: 5,
    items: [],
    ...overrides,
  };
}

/** Three charges that add up to 51.20 (18.80 at the Freedom Shop), as the mockup draws them. */
export function runningCharges(): WireTx[] {
  return [
    tx({ id: 101, posted_at: '2026-11-22T09:15:00+05:00', outlet: SHOP, check_num: '48302', amount: 11.3, items: ['Shampoo', 'Phone top-up card'] }),
    tx({
      id: 102,
      posted_at: '2026-11-21T20:26:00+05:00',
      outlet: 'Test Restaurant',
      check_num: '48217',
      amount: 32.4,
      items: ['Team dinner share: 2 mains', '2 juices'],
    }),
    tx({ id: 103, posted_at: '2026-11-21T12:40:00+05:00', outlet: SHOP, check_num: '48188', amount: 7.5, items: ['Instant noodles x 3', 'Soft drink'] }),
  ];
}

/** The closed period before: one charge of 9.40 at the Freedom Shop. */
export function previousCharges(): WireTx[] {
  return [tx({ id: 90, posted_at: '2026-11-20T18:05:00+05:00', outlet: SHOP, check_num: '47960', amount: 9.4, items: ['Toothpaste', 'Snacks'] })];
}

export function staffRows(): WireStaff[] {
  const base = { position: 'Agent', status: 'Active', last_synced_at: '2026-11-22T09:38:00+05:00' };
  return [
    { ...base, staff_id: 'TEST0001', name: 'Test Person One', department: 'Front Office', amount: 88.6, transaction_count: 9, limit_ratio: 0.92 },
    { ...base, staff_id: 'TEST0002', name: 'Test Person Two', department: 'Spa', amount: 72.25, transaction_count: 7, limit_ratio: null },
    { ...base, staff_id: 'TEST0003', name: 'Test Person Three', department: 'Maintenance', amount: 64, transaction_count: 8, limit_ratio: 0.8 },
    { ...base, staff_id: 'TEST0004', name: 'Test Person Four', department: 'Front Office', amount: 51.2, transaction_count: 3, limit_ratio: 0.79 },
    { ...base, staff_id: 'TEST0005', name: 'Test Person Five', department: 'Housekeeping', amount: 31.5, transaction_count: 1, limit_ratio: 1.25 },
  ];
}

export interface PortalState {
  limit: { enabled: boolean; limit: number; methods: string[] };
  /** The person's own charges by period, newest first. */
  mine: Record<string, WireTx[]>;
  lastSyncedAt: string | null;
  /** The running period, as `GET /city-ledger/current` names it. */
  running: string;
  /** The All staff list, any order (the route sorts by amount). */
  staff: WireStaff[];
  /** One person's charges by staff code, oldest first. */
  staffCharges: Record<string, WireTx[]>;
  /** Money the portal adds to a person's total that no listed charge shows (so a test can tell a total read from an answer from one summed on the phone). */
  staffExtra: Record<string, number>;
  /** How many charges a page of the person's ledger holds, and how many staff a page of the list holds. */
  mineFirstPageSize: number;
  adminPageSize: number;
}

export function createPortalState(overrides: Partial<PortalState> = {}): PortalState {
  return {
    limit: { enabled: true, limit: 60, methods: ['whatsapp'] },
    mine: { [RUNNING]: runningCharges(), [PREVIOUS]: previousCharges() },
    lastSyncedAt: '2026-11-22T09:38:00+05:00',
    running: RUNNING,
    staff: staffRows(),
    staffCharges: {
      TEST0001: [
        tx({ id: 201, posted_at: '2026-11-21T08:10:00+05:00', outlet: SHOP, check_num: '50001', amount: 20, items: ['Groceries'] }),
        tx({ id: 202, posted_at: '2026-11-22T08:30:00+05:00', outlet: 'Test Restaurant', check_num: '50002', amount: 30.5, items: ['Dinner'] }),
      ],
    },
    staffExtra: {},
    mineFirstPageSize: 25,
    adminPageSize: 50,
    ...overrides,
  };
}

const sum = (rows: readonly WireTx[]) => Math.round(rows.reduce((total, row) => total + row.amount, 0) * 100) / 100;

function page(req: { query: Record<string, unknown> }): number {
  const value = Math.floor(Number(req.query.page ?? 1));
  return Number.isFinite(value) && value >= 1 ? value : 1;
}

export interface InstallOptions {
  /** The person's own ledger answers only once this promise has settled: for a test of what shows while it loads. */
  holdLedger?: Promise<unknown>;
  /** The same for the All staff list. */
  holdAdmin?: Promise<unknown>;
  /** The same for one person's charges. */
  holdStaff?: Promise<unknown>;
}

/** Puts the seven routes on a fake server, answering from `state`. */
export function installLedgerRoutes(server: FakeServer, state: PortalState, options: InstallOptions = {}): void {
  server.get('/city-ledger', async (req) => {
    if (options.holdLedger) await options.holdLedger;
    const month = String(req.query.month ?? state.running);
    const rows = state.mine[month] ?? [];
    const number = page(req);
    const size = state.mineFirstPageSize;
    return ok(
      {
        month,
        period: periodBounds(month),
        total: sum(rows),
        freedom_shop_total: sum(rows.filter((row) => row.outlet === SHOP)),
        other_outlets_total: sum(rows.filter((row) => row.outlet !== SHOP)),
        last_synced_at: rows.length > 0 ? state.lastSyncedAt : null,
        limit: state.limit,
        transactions: rows.slice((number - 1) * size, number * size),
      },
      { page: number, per_page: size, total: rows.length },
    );
  });

  server.get('/city-ledger/current', () => {
    const rows = state.mine[state.running] ?? [];
    return ok({
      has_data: rows.length > 0,
      total: sum(rows),
      month: state.running,
      month_name: 'December 2026',
      period: periodBounds(state.running),
      limit: { enabled: state.limit.enabled, limit: state.limit.limit },
    });
  });

  server.put('/city-ledger/settings', (req) => {
    const body = (req.body ?? {}) as { notify_enabled?: unknown; limit?: unknown; notify_methods?: unknown };
    if (typeof body.notify_enabled !== 'boolean') return validationFailed({ notify_enabled: ['The notify enabled field is required.'] });
    const limit = body.limit === null || body.limit === undefined ? 0 : Number(body.limit);
    const methods = Array.isArray(body.notify_methods) ? (body.notify_methods as string[]) : [];
    if (body.notify_enabled && !(limit > 0)) return validationFailed({ limit: ['Enter a limit above 0.'] });
    state.limit = body.notify_enabled ? { enabled: true, limit, methods } : { enabled: false, limit: 0, methods: [] };
    return ok({ limit: state.limit });
  });

  server.get('/admin/city-ledger', async (req) => {
    if (options.holdAdmin) await options.holdAdmin;
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const matching = state.staff
      .filter((row) => search === '' || row.staff_id.toLowerCase().includes(search) || (row.name ?? '').toLowerCase().includes(search))
      .sort((a, b) => b.amount - a.amount);
    const number = page(req);
    const size = state.adminPageSize;
    return ok(
      {
        period: periodBounds(String(req.query.month ?? state.running)),
        total_amount: Math.round(matching.reduce((total, row) => total + row.amount, 0) * 100) / 100,
        staff_count: matching.length,
        rows: matching.slice((number - 1) * size, number * size),
      },
      { page: number, per_page: size, total: matching.length },
    );
  });

  server.get('/admin/city-ledger/staff/:staffId', async (req) => {
    if (options.holdStaff) await options.holdStaff;
    const code = String(req.params.staffId).toUpperCase();
    const rows = state.staffCharges[code] ?? [];
    const person = state.staff.find((row) => row.staff_id === code);
    return ok({
      staff: person ? { id: 7, staff_id: code, name: person.name, department: person.department, position: person.position } : null,
      month: String(req.query.month ?? state.running),
      period: periodBounds(String(req.query.month ?? state.running)),
      transactions: rows,
      total_amount: sum(rows) + (state.staffExtra[code] ?? 0),
    });
  });

  server.patch(
    '/admin/city-ledger/transactions/:id',
    (req) => {
      const id = Number(req.params.id);
      const body = (req.body ?? {}) as { amount?: unknown };
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount < 0) return validationFailed({ amount: ['The amount must be 0 or more.'] });
      for (const rows of Object.values(state.staffCharges)) {
        const found = rows.find((row) => row.id === id);
        if (found) {
          found.amount = amount;
          const code = Object.keys(state.staffCharges).find((key) => state.staffCharges[key] === rows) ?? '';
          return ok({ transaction: found, total_amount: sum(rows) + (state.staffExtra[code] ?? 0) });
        }
      }
      return notFound();
    },
    { idempotency: 'required' },
  );
}
