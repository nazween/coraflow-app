/**
 * Test helpers of the Activity log module: made-up log rows (`TP9001` style staff IDs, which belong to nobody), the answers
 * of the three endpoints on the fake server, and the capability lists of the two roles that may use the module.
 * Tests only; the app never imports this folder.
 */
import { notFound, ok, page } from '@/testing/envelope';
import type { FakeServer } from '@/testing/fakeServer';

/** An Admin holds both keys. */
export const ADMIN_CAPS = ['activity_log.access', 'activity_log.trail'];
/** A Super Admin may read the two logs but not the trails. */
export const SUPER_ADMIN_CAPS = ['activity_log.access'];

export interface UserLogRecord {
  id: number;
  user_name: string | null;
  email: string | null;
  phone_number: string | null;
  status: string | null;
  role: string | null;
  action: string | null;
  at: string | null;
}

export interface SigninLogRecord {
  id: number;
  name: string | null;
  staff_id: string | null;
  description: string | null;
  at: string | null;
}

export interface TrailRecord {
  at: string | null;
  at_label: string;
  text: string;
}

const two = (n: number) => String(n).padStart(2, '0');

/** User log row number `n` (1 to 99): id 100 + n. Odd rows are updates, even rows deletes. */
export function userLog(n: number, overrides: Partial<UserLogRecord> = {}): UserLogRecord {
  return {
    id: 100 + n,
    user_name: `Test Person ${two(n)}`,
    email: `person${two(n)}@example.test`,
    phone_number: `70000${two(n)}`,
    status: 'Active',
    role: n % 3 === 0 ? 'HOD' : 'Employee',
    action: n % 2 === 0 ? 'Delete' : 'Update',
    // The website's own text: weekday, month, day, year, time. It is never parsed.
    at: `Mon, Nov 23, 2026 9:${two(n)} AM`,
    ...overrides,
  };
}

/** Sign-in log row number `n` (1 to 99): id 200 + n. */
export function signinLog(n: number, overrides: Partial<SigninLogRecord> = {}): SigninLogRecord {
  return {
    id: 200 + n,
    name: `Test Person ${two(n)}`,
    staff_id: `TP90${two(n)}`,
    description: n % 2 === 0 ? 'Has log out' : 'Has log in with PIN (app)',
    at: `Tue, Nov 24, 2026 8:${two(n)} AM`,
    ...overrides,
  };
}

/** Trail line number `n`: the 10th of November 2026, one minute apart, `n` minutes past ten. */
export function trailEntry(n: number, overrides: Partial<TrailRecord> = {}): TrailRecord {
  const minute = two(n);
  return {
    at: `2026-11-10T10:${minute}:00+05:00`,
    at_label: `10 Nov 2026, 10:${minute}:00`,
    text: `Test Person ${two(n)} (TP90${two(n)}) changed the trip`,
    ...overrides,
  };
}

export interface ActivityLogRoutes {
  /** The rows the fake server holds. Routes read these lists, so a test can change them after the install. */
  users: UserLogRecord[];
  signins: SigninLogRecord[];
  /** Trails by `<type>/<id>`, newest first, as the server sends them. */
  trails: Record<string, TrailRecord[]>;
}

const TRAIL_TYPES = ['trip', 'event', 'attendance_sheet'];

/** Rows of a list newest id first, narrowed by `q` (any column, any letter case) and cut by the cursor and the limit. */
function pageOf<T extends { id: number }>(rows: readonly T[], columns: readonly (keyof T)[], query: Record<string, string | string[]>) {
  const q = String(query.q ?? '').toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(query.limit ?? 25) || 25));
  const after = typeof query.cursor === 'string' && query.cursor.startsWith('after:') ? Number(query.cursor.slice(6)) : Infinity;

  const matches = [...rows]
    .sort((a, b) => b.id - a.id)
    .filter((row) => row.id < after)
    .filter((row) => q === '' || columns.some((column) => String(row[column] ?? '').toLowerCase().includes(q)));
  const slice = matches.slice(0, limit);
  const next = matches.length > limit ? `after:${slice[slice.length - 1].id}` : null;
  return page(slice, next);
}

/**
 * Puts the three routes on a fake server, keeping to the API reference: newest id first, `?q=` looked for in the columns the
 * real endpoint searches, a cursor the route itself issued, `meta {next_cursor, has_more}`, and a 404 for a subject type
 * other than trip, event or attendance_sheet. Returns the held rows so a test can see or change them.
 */
export function installActivityLogRoutes(server: FakeServer, initial: Partial<ActivityLogRoutes> = {}): ActivityLogRoutes {
  const state: ActivityLogRoutes = { users: initial.users ?? [], signins: initial.signins ?? [], trails: initial.trails ?? {} };

  server.get('/admin/activity-log', (request) =>
    pageOf(state.users, ['user_name', 'email', 'phone_number', 'status', 'role', 'action'], request.query),
  );
  server.get('/admin/signin-log', (request) => pageOf(state.signins, ['name', 'staff_id'], request.query));
  server.get('/admin/activity-trail/:type/:id', (request) => {
    if (!TRAIL_TYPES.includes(request.params.type)) return notFound();
    return ok({ entries: state.trails[`${request.params.type}/${request.params.id}`] ?? [] });
  });

  return state;
}
