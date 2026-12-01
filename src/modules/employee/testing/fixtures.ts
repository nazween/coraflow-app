/**
 * Test helpers of the Employees module: made-up people (`TP9001` style staff IDs, which pass the staff-ID rule and belong
 * to nobody), the answers of `/hr/employees` on the fake server, and the capability lists of the roles that use the module.
 * Tests only; the app never imports this folder.
 */
import { ok, created, noContent, page, validationFailed, apiError, type FakeRequest, type FakeServer } from '@/testing';

export const OPTIONS_BODY = {
  departments: ['Test Kitchen', 'Test Rooms'],
  roles: ['Admin', 'Super Admin', 'HOD', 'Employee', 'Security'],
  statuses: ['Active', 'Inactive'],
  genders: ['Male', 'Female'],
  flags: [
    { key: 'gatepass_approval', label: 'Gate pass approval' },
    { key: 'can_post_feed', label: 'Can post to the feed' },
  ],
  staff_id_pattern: '/^(CCM0\\d{3}|TGI0\\d{3}|TP\\d{4})$/i',
};

export interface PersonRecord {
  id: number;
  staff_id: string;
  name: string;
  position: string | null;
  department: string | null;
  avatar_url: string | null;
  status: 'Active' | 'Inactive';
  email_verified: boolean;
  phone_verified: boolean;
  email: string | null;
  phone_number: string | null;
  gender: string | null;
  birth_date: string | null;
  join_date: string | null;
  passport_exp_date: string | null;
  work_permit_exp_date: string | null;
  id_no: string | null;
  passport_no: string | null;
  role: string;
  first_login: boolean;
  flags: Record<string, boolean | string | null>;
  manageable: boolean;
  sections: { signin_methods: boolean; permissions: boolean; wifi: boolean; city_ledger: boolean };
}

/** Person number `n` (1 to 99): id 500 + n, staff ID `TP90nn`. */
export function person(n: number, overrides: Partial<PersonRecord> = {}): PersonRecord {
  const digits = String(n).padStart(2, '0');
  return {
    id: 500 + n,
    staff_id: `TP90${digits}`,
    name: `Test Person ${digits}`,
    position: n % 2 === 0 ? 'Test Clerk' : 'Test Cook',
    department: n % 2 === 0 ? 'Test Rooms' : 'Test Kitchen',
    avatar_url: null,
    status: 'Active',
    email_verified: n % 3 !== 0,
    phone_verified: false,
    email: `person${digits}@example.test`,
    phone_number: `70000${digits}`,
    gender: n % 2 === 0 ? 'Female' : 'Male',
    birth_date: '1990-04-05',
    join_date: '2020-01-02',
    passport_exp_date: null,
    work_permit_exp_date: null,
    id_no: `A00${digits}`,
    passport_no: null,
    role: 'Employee',
    first_login: false,
    flags: { gatepass_approval: false, can_post_feed: true },
    manageable: true,
    sections: { signin_methods: true, permissions: true, wifi: false, city_ledger: false },
    ...overrides,
  };
}

const LIST_KEYS = ['id', 'staff_id', 'name', 'position', 'department', 'avatar_url', 'status', 'email_verified', 'phone_verified'] as const;

/** The nine keys the list answers with. */
export function listItem(record: PersonRecord) {
  return Object.fromEntries(LIST_KEYS.map((key) => [key, record[key]]));
}

export interface EmployeeRoutes {
  /** The people the fake server holds. Routes read and change this list. */
  people: PersonRecord[];
}

/**
 * Puts the HR routes on a fake server: the filtered, cursor-paged list, options, check, detail, change, status, delete,
 * photo and password reset, each keeping to the envelope and the rules of the API reference (a duplicate is a 422, and so on).
 * Returns the list of people, so a test can see what the server changed.
 */
export function installEmployeeRoutes(server: FakeServer, people: PersonRecord[] = []): EmployeeRoutes {
  const state: EmployeeRoutes = { people };
  const find = (request: FakeRequest) => state.people.find((p) => String(p.id) === request.params.id);

  server.get('/hr/employees', (request) => {
    const q = String(request.query.q ?? '').toLowerCase();
    const status = String(request.query.status ?? 'active') === 'inactive' ? 'Inactive' : 'Active';
    const department = String(request.query.department ?? '');
    const verification = String(request.query.verification ?? '');
    const limit = Number(request.query.limit ?? 25);
    const offset = Number(request.query.cursor ?? 0);
    const matches = state.people.filter(
      (p) =>
        p.status === status &&
        (q === '' || [p.name, p.staff_id, p.position ?? ''].some((text) => text.toLowerCase().includes(q))) &&
        (department === '' || p.department === department) &&
        (verification === '' || (verification === 'verified') === (p.email_verified || p.phone_verified)),
    );
    const slice = matches.slice(offset, offset + limit);
    const next = offset + limit < matches.length ? String(offset + limit) : null;
    const reply = page(slice.map(listItem), next);
    (reply.body as { meta: Record<string, unknown> }).meta.total = matches.length;
    return reply;
  });

  server.get('/hr/employees/options', ok(OPTIONS_BODY));

  server.post('/hr/employees/check', (request) => {
    const body = (request.body ?? {}) as Record<string, string>;
    const has = (key: keyof PersonRecord, value: string | undefined) =>
      value !== undefined && state.people.some((p) => String(p[key] ?? '').toLowerCase() === value.toLowerCase());
    return ok({
      staff_id_exists: has('staff_id', body.staff_id),
      email_exists: has('email', body.email),
      phone_exists: has('phone_number', body.phone_number),
    });
  });

  server.post(
    '/hr/employees',
    (request) => {
      const body = request.body as Record<string, unknown>;
      const clash = state.people.find((p) => p.staff_id.toLowerCase() === String(body.staff_id ?? '').toLowerCase());
      if (clash) return validationFailed({ staff_id: ['The staff ID has already been taken.'] });
      const next = person(state.people.length + 40, {
        name: String(body.name),
        staff_id: String(body.staff_id),
        email: String(body.email),
        department: String(body.department),
        position: String(body.position),
        role: String(body.role),
      });
      state.people.push(next);
      return created(next);
    },
    { idempotency: 'required' },
  );

  server.get('/hr/employees/:id', (request) => {
    const found = find(request);
    return found ? ok(found) : apiError('not_found', "We couldn't find that person.", 404);
  });

  server.patch(
    '/hr/employees/:id',
    (request) => {
      const found = find(request);
      if (!found) return apiError('not_found', "We couldn't find that person.", 404);
      Object.assign(found, request.body as object);
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/hr/employees/:id/status',
    (request) => {
      const found = find(request);
      if (!found) return apiError('not_found', "We couldn't find that person.", 404);
      found.status = (request.body as { status: 'Active' | 'Inactive' }).status;
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/hr/employees/:id',
    (request) => {
      const found = find(request);
      if (!found) return apiError('not_found', "We couldn't find that person.", 404);
      if ((request.body as { confirm_staff_id?: string } | null)?.confirm_staff_id !== found.staff_id) {
        return validationFailed({ confirm_staff_id: ['That is not the staff ID.'] });
      }
      state.people = state.people.filter((p) => p !== found);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.post('/hr/employees/:id/avatar', ok({ avatar_url: 'https://portal.test/assets/images/new-photo.jpg' }), {
    idempotency: 'required',
  });

  server.post(
    '/hr/employees/:id/password-reset',
    (request) => {
      const body = request.body as { mode: string; force_change?: boolean };
      return ok({ mode: body.mode, force_change: body.force_change ?? true });
    },
    { idempotency: 'required' },
  );

  return state;
}

/** Capabilities of an Admin: the whole module, including the Admin-only fields. */
export const ADMIN_CAPS = [
  'employee.access',
  'employee.menu',
  'employee.hr',
  'employee.hod',
  'employee.admin_fields',
  'department.access',
  'signin_admin.access',
  'settings.access',
];

/** Capabilities of the HR head of department: the module, but not the Admin-only fields. */
export const HR_CAPS = ['employee.access', 'employee.menu', 'employee.hr', 'employee.hod', 'department.access'];

/** Capabilities of a head of department of any other department. */
export const HOD_CAPS = ['employee.access', 'employee.menu', 'employee.hod'];
