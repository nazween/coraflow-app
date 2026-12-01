/**
 * Test helpers of the Permissions screens: made-up people (`TP9001` style staff IDs that belong to nobody), the 18 flags, and
 * a fake portal that keeps the people, the templates and the history in memory and answers `/admin/permissions` the way the
 * real one does (wave D 5.8, `admin_permissions.md`): strict booleans, 1 to 200 ids, the 404 for an unknown person, the history
 * rows, "Inactive" people left out of the list. Tests only; the app never imports this folder.
 */
import { ok, notFound, paged, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

import { PEOPLE_PER_PAGE, type FlagInfo, type HistoryEntry, type Person, type Template } from '../schemas';

export const FLAG_KEYS = [
  'executive_office',
  'gatepass_approval',
  'buggy_request_permission',
  'buggy_sms_recipient',
  'city_ledger_admin',
  'service_charge_admin',
  'can_post_feed',
  'can_delete_feed_posts',
  'can_log_ta_mentions',
  'career_management',
  'transport_management',
  'audit_management',
  'fsms_management',
  'housekeeping_management',
  'guestid_access',
  'accommodation_access',
  'survey_management',
  'attendance_management',
] as const;

const LABELS: Record<(typeof FLAG_KEYS)[number], string> = {
  executive_office: 'Executive Office',
  gatepass_approval: 'Gate pass approval',
  buggy_request_permission: 'Buggy requests',
  buggy_sms_recipient: 'Buggy SMS',
  city_ledger_admin: 'City ledger admin',
  service_charge_admin: 'Service charge admin',
  can_post_feed: 'Feed posting',
  can_delete_feed_posts: 'Delete feed posts',
  can_log_ta_mentions: 'Log TripAdvisor mentions',
  career_management: 'Careers',
  transport_management: 'Transport',
  audit_management: 'Audit',
  fsms_management: 'Food safety',
  housekeeping_management: 'Housekeeping',
  guestid_access: 'Guest ID',
  accommodation_access: 'Accommodation',
  survey_management: 'Surveys',
  attendance_management: 'Attendance sheets',
};

export const FLAGS: FlagInfo[] = FLAG_KEYS.map((key) => ({ key, label: LABELS[key], description: `Test description of ${LABELS[key]}` }));

export const CATALOG_BODY = {
  flags: FLAGS,
  departments: ['Test Kitchen', 'Test Rooms'],
  roles: ['Admin', 'Employee', 'HOD'],
  audit_roles: ['admin', 'manager', 'inspector', 'viewer'],
  housekeeping_roles: ['attendant', 'minibar', 'admin'],
};

/** What an Admin holds (the Settings capability). The server also refuses everyone else. */
export const ADMIN_CAPS = ['settings.access', 'settings.menu'];

export function noFlags(): Record<string, boolean> {
  return Object.fromEntries(FLAG_KEYS.map((key) => [key, false]));
}

export function flagsOf(on: readonly string[]): Record<string, boolean> {
  return { ...noFlags(), ...Object.fromEntries(on.map((key) => [key, true])) };
}

export interface PersonRecord extends Person {
  status: 'Active' | 'Inactive';
}

/** Person number `n` (1 to 99): id 600 + n, staff ID `TP90nn`, in "Test Kitchen" (odd n) or "Test Rooms" (even n). */
export function person(n: number, overrides: Partial<PersonRecord> = {}): PersonRecord {
  const digits = String(n).padStart(2, '0');
  return {
    id: 600 + n,
    staff_id: `TP90${digits}`,
    name: `Test Person ${digits}`,
    department: n % 2 === 0 ? 'Test Rooms' : 'Test Kitchen',
    role: 'Employee',
    position: n % 2 === 0 ? 'Test Clerk' : 'Test Cook',
    avatar_url: null,
    flags: noFlags(),
    audit_role: null,
    housekeeping_role: null,
    status: 'Active',
    ...overrides,
  };
}

export function people(count: number, make: (n: number) => PersonRecord = person): PersonRecord[] {
  return Array.from({ length: count }, (_, i) => make(i + 1));
}

export function template(id: number, name: string, on: readonly string[], description: string | null = null): Template {
  return { id, name, description, flags: flagsOf(on), flag_count: on.length };
}

/** What the portal's JSON gives for one person: the nine keys, no status. */
export function item(record: PersonRecord): Person {
  const { status: _status, ...rest } = record;
  return { ...rest, flags: { ...rest.flags } };
}

export interface Portal {
  people: PersonRecord[];
  templates: Template[];
  history: Map<number, HistoryEntry[]>;
}

export interface PortalOptions {
  people?: PersonRecord[];
  templates?: Template[];
}

const ISO = (n: number) => `2026-11-${String(10 + (n % 10)).padStart(2, '0')}T09:30:00+05:00`;

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function ids(body: unknown): number[] | null {
  const raw = (body as { user_ids?: unknown } | null)?.user_ids;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 200) return null;
  if (!raw.every((id) => Number.isInteger(id) && id >= 1)) return null;
  return [...new Set(raw as number[])];
}

function permissionsOf(body: unknown): Record<string, boolean> | null {
  const raw = (body as { permissions?: unknown } | null)?.permissions;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return null;
  for (const [key, value] of entries) {
    if (!(FLAG_KEYS as readonly string[]).includes(key) || !isBool(value)) return null;
  }
  return raw as Record<string, boolean>;
}

/**
 * A portal that serves `/admin/permissions`. The state it returns is what the tests assert on: the people (with their flags
 * after every write), the templates and the history. Writes follow the real server's rules, so a request the real one would
 * refuse is a 422 here too.
 */
export function installPermissionRoutes(server: FakeServer, options: PortalOptions = {}): Portal {
  const portal: Portal = {
    people: options.people ?? people(3),
    templates: options.templates ?? [template(1, 'Front desk', ['can_post_feed', 'gatepass_approval']), template(2, 'Nothing', [])],
    history: new Map(),
  };
  let logId = 1;

  const find = (id: number) => portal.people.find((p) => p.id === id);
  const record = (user: PersonRecord, permission: string, label: string, oldValue: boolean, newValue: boolean, source: string, detail: string | null) => {
    const row: HistoryEntry = {
      id: logId,
      changed_by: { id: 1, name: 'Test Admin' },
      permission,
      permission_label: label,
      old_value: oldValue,
      new_value: newValue,
      source,
      source_detail: detail,
      created_at: ISO(logId),
    };
    logId += 1;
    portal.history.set(user.id, [row, ...(portal.history.get(user.id) ?? [])]);
  };
  const setFlag = (user: PersonRecord, key: string, value: boolean, source: string, detail: string | null) => {
    if (user.flags[key] === value) return false;
    record(user, key, LABELS[key as keyof typeof LABELS] ?? key, user.flags[key] === true, value, source, detail);
    user.flags = { ...user.flags, [key]: value };
    return true;
  };
  const active = () => portal.people.filter((p) => p.status === 'Active');

  server.get('/admin/permissions', () => ok(CATALOG_BODY, CATALOG_BODY));

  server.get('/admin/permissions/users', (req: FakeRequest) => {
    const q = req.query;
    const one = (name: string) => (typeof q[name] === 'string' ? (q[name] as string) : '');
    const department = one('department');
    const role = one('role');
    const search = one('search').toLowerCase();
    const has = one('has_permission');
    const page = Math.max(1, Number(one('page')) || 1);
    const rows = active()
      .filter((p) => department === '' || department === 'all' || p.department === department)
      .filter((p) => role === '' || role === 'all' || p.role === role)
      .filter((p) => search === '' || p.name.toLowerCase().includes(search) || p.staff_id.toLowerCase().includes(search))
      .filter((p) => !(FLAG_KEYS as readonly string[]).includes(has) || p.flags[has] === true)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    const start = (page - 1) * PEOPLE_PER_PAGE;
    return paged(rows.slice(start, start + PEOPLE_PER_PAGE).map(item), { page, per_page: PEOPLE_PER_PAGE, total: rows.length });
  });

  server.get('/admin/permissions/stats', () => {
    const by_flag = Object.fromEntries(FLAG_KEYS.map((key) => [key, active().filter((p) => p.flags[key] === true).length]));
    return ok({ total: active().length, by_flag });
  });

  server.get('/admin/permissions/users/:id/log', (req) => {
    const user = find(Number(req.params.id));
    return user ? ok(portal.history.get(user.id) ?? []) : notFound();
  });

  server.get('/admin/permissions/users/:id', (req) => {
    const user = find(Number(req.params.id));
    return user ? ok(item(user)) : notFound();
  });

  server.patch(
    '/admin/permissions/users/:id',
    (req) => {
      const user = find(Number(req.params.id));
      if (!user) return notFound();
      const body = req.body as { permission?: unknown; value?: unknown } | null;
      if (typeof body?.permission !== 'string' || !(FLAG_KEYS as readonly string[]).includes(body.permission)) {
        return validationFailed({ permission: ['The selected permission is invalid.'] });
      }
      if (!isBool(body.value)) return validationFailed({ value: ['The value field must be true or false.'] });
      setFlag(user, body.permission, body.value, 'single', null);
      return ok(item(user));
    },
    { idempotency: 'required' },
  );

  server.put(
    '/admin/permissions/users/:id/audit-role',
    (req) => {
      const user = find(Number(req.params.id));
      if (!user) return notFound();
      const value = (req.body as { audit_role?: unknown } | null)?.audit_role;
      if (value !== null && !CATALOG_BODY.audit_roles.includes(value as string)) return validationFailed({ audit_role: ['The selected audit role is invalid.'] });
      record(user, 'audit_role', 'Audit role', user.audit_role !== null, value !== null, 'single', `${user.audit_role ?? 'none'} → ${(value as string | null) ?? 'none'}`);
      user.audit_role = value as string | null;
      return ok(item(user));
    },
    { idempotency: 'required' },
  );

  server.put(
    '/admin/permissions/users/:id/housekeeping-role',
    (req) => {
      const user = find(Number(req.params.id));
      if (!user) return notFound();
      const value = (req.body as { housekeeping_role?: unknown } | null)?.housekeeping_role;
      if (value !== null && !CATALOG_BODY.housekeeping_roles.includes(value as string)) {
        return validationFailed({ housekeeping_role: ['The selected housekeeping role is invalid.'] });
      }
      record(user, 'housekeeping_role', 'Housekeeping role', user.housekeeping_role !== null, value !== null, 'single', `${user.housekeeping_role ?? 'none'} → ${(value as string | null) ?? 'none'}`);
      user.housekeeping_role = value as string | null;
      return ok(item(user));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/admin/permissions/bulk',
    (req) => {
      const list = ids(req.body);
      if (!list) return validationFailed({ user_ids: ['Pick between 1 and 200 people.'] });
      const permissions = permissionsOf(req.body);
      if (!permissions) return validationFailed({ permissions: ['Pick at least one permission, each true or false.'] });
      const found = list.map(find).filter((p): p is PersonRecord => p !== undefined);
      for (const user of found) for (const [key, value] of Object.entries(permissions)) setFlag(user, key, value, 'bulk', null);
      return ok({ updated: found.length });
    },
    { idempotency: 'required' },
  );

  const filtered = (body: unknown) => {
    const { filter_type: type, filter_value: value } = (body ?? {}) as { filter_type?: unknown; filter_value?: unknown };
    if ((type !== 'department' && type !== 'role') || typeof value !== 'string' || value === '') return null;
    return active().filter((p) => (type === 'department' ? p.department === value : p.role === value));
  };

  server.post('/admin/permissions/by-filter/preview', (req) => {
    const rows = filtered(req.body);
    return rows ? ok({ count: rows.length }) : validationFailed({ filter_value: ['Choose a department or a role.'] });
  });

  server.post(
    '/admin/permissions/by-filter',
    (req) => {
      const rows = filtered(req.body);
      if (!rows) return validationFailed({ filter_value: ['Choose a department or a role.'] });
      const permissions = permissionsOf(req.body);
      if (!permissions) return validationFailed({ permissions: ['Pick at least one permission, each true or false.'] });
      const body = req.body as { filter_type: string; filter_value: string };
      for (const user of rows) for (const [key, value] of Object.entries(permissions)) setFlag(user, key, value, 'filter', `${body.filter_type}: ${body.filter_value}`);
      return ok({ updated: rows.length });
    },
    { idempotency: 'required' },
  );

  server.get('/admin/permissions/templates', () => ok(portal.templates));

  const templateRun = (body: unknown) => {
    const list = ids(body);
    if (!list) return { error: validationFailed({ user_ids: ['Pick between 1 and 200 people.'] }) };
    const tpl = portal.templates.find((t) => t.id === (body as { template_id?: unknown }).template_id);
    if (!tpl) return { error: notFound() };
    return { tpl, users: list.map(find).filter((p): p is PersonRecord => p !== undefined) };
  };

  server.post('/admin/permissions/templates/apply/preview', (req) => {
    const run = templateRun(req.body);
    if ('error' in run) return run.error;
    let grants = 0;
    let removals = 0;
    for (const user of run.users) {
      for (const key of FLAG_KEYS) {
        const want = run.tpl!.flags[key] === true;
        if (user.flags[key] === want) continue;
        if (want) grants += 1;
        else removals += 1;
      }
    }
    return ok({ users: run.users.length, grants, removals });
  });

  server.post(
    '/admin/permissions/templates/apply',
    (req) => {
      const run = templateRun(req.body);
      if ('error' in run) return run.error;
      for (const user of run.users) for (const key of FLAG_KEYS) setFlag(user, key, run.tpl!.flags[key] === true, 'template', run.tpl!.name);
      return ok({ updated: run.users.length });
    },
    { idempotency: 'required' },
  );

  return portal;
}
