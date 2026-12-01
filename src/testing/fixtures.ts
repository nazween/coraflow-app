/**
 * Made-up people for tests: one `Me` (the answer of `GET /me`) per role of the portal. Nobody here is real: ids are
 * `TEST0001` style and every name starts with "Test". The capability lists are SAMPLES in the shape of master plan
 * section 6, enough for a screen test to have something to ask `useCan` about. The server's real lists come from
 * `App\Services\Access\Capabilities`; a test that needs an exact set passes its own (`renderWithApp(ui, { caps })`).
 *
 *   meFixture('hod')                  a fresh `Me` for the role; change anything with the second argument
 *   fixtures.admin                    the same, as a property (each read makes a fresh copy)
 *   loginPayloadFor(me, { token })    what every sign-in method answers (plan 5.8)
 *   FIXTURE_PASSWORD                  the password the fake server accepts for every fixture person
 *
 * `security` and `sysadmin` are the shared accounts (`User::NO_PIN_IDS`): their tokens are shared, so the phone counts
 * as shared while they are signed in and the PIN sign-in is unavailable to them.
 */
import type { ForcedState, LoginPayload, Me, MeUser, SessionUser } from '@/lib/auth';

export type RoleName = 'admin' | 'hod' | 'hrHod' | 'employee' | 'security' | 'sysadmin';

export const ROLE_NAMES: readonly RoleName[] = ['admin', 'hod', 'hrHod', 'employee', 'security', 'sysadmin'];

/** The password of every fixture person on the fake server. It protects nothing. */
export const FIXTURE_PASSWORD = 'test-password-1';

interface RoleSpec {
  id: number;
  staffId: string;
  name: string;
  /** The role as the portal stores it: Admin, HOD, Employee or Security. */
  role: string;
  department: string;
  position: string;
  shared: boolean;
  capabilities: string[];
}

const EVERYONE = [
  'me.access',
  'feed.access',
  'feed.menu',
  'feed.post',
  'notification.access',
  'notification.menu',
  'profile.access',
  'profile.menu',
  'settings.access',
  'settings.menu',
  'wifi.access',
  'wifi.menu',
];

const EMPLOYEE_APPS = [
  'exit_pass.access',
  'exit_pass.menu',
  'exit_pass.create',
  'task.access',
  'task.menu',
  'calendar.access',
  'calendar.menu',
];

const HOD_APPS = [
  ...EMPLOYEE_APPS,
  'exit_pass.approve',
  'employee.access',
  'employee.menu',
  'department.access',
  'department.menu',
  'attendance.access',
  'attendance.menu',
  'attendance.sign_off',
];

const HR_APPS = [
  ...HOD_APPS,
  'attendance.hr',
  'career.access',
  'career.menu',
  'career.admin',
  'survey.access',
  'survey.menu',
];

const ADMIN_APPS = [
  ...HR_APPS,
  'wifi.admin',
  'gate_pass.access',
  'gate_pass.menu',
  'trip.access',
  'trip.menu',
  'signin_admin.access',
  'signin_admin.menu',
  'activity_log.access',
  'activity_log.menu',
];

const SECURITY_APPS = [
  'exit_pass.access',
  'exit_pass.menu',
  'exit_pass.security_check',
  'gate_pass.access',
  'gate_pass.menu',
  'gate_pass.check',
];

const SPECS: Record<RoleName, RoleSpec> = {
  admin: {
    id: 9001,
    staffId: 'TEST0001',
    name: 'Test Admin',
    role: 'Admin',
    department: 'Test Operations',
    position: 'Test Manager',
    shared: false,
    capabilities: [...EVERYONE, ...ADMIN_APPS],
  },
  hod: {
    id: 9002,
    staffId: 'TEST0002',
    name: 'Test Hod',
    role: 'HOD',
    department: 'Test Kitchen',
    position: 'Test Head',
    shared: false,
    capabilities: [...EVERYONE, ...HOD_APPS],
  },
  hrHod: {
    id: 9003,
    staffId: 'TEST0003',
    name: 'Test Hr Hod',
    role: 'HOD',
    department: 'Human Resources',
    position: 'Test HR Head',
    shared: false,
    capabilities: [...EVERYONE, ...HR_APPS],
  },
  employee: {
    id: 9004,
    staffId: 'TEST0004',
    name: 'Test Employee',
    role: 'Employee',
    department: 'Test Kitchen',
    position: 'Test Cook',
    shared: false,
    capabilities: [...EVERYONE, ...EMPLOYEE_APPS],
  },
  security: {
    id: 9005,
    staffId: 'TEST0005',
    name: 'Test Gate',
    role: 'Security',
    department: 'Security',
    position: 'Test Guard',
    shared: true,
    capabilities: [...EVERYONE, ...SECURITY_APPS],
  },
  sysadmin: {
    id: 9006,
    staffId: 'TEST0006',
    name: 'Test Sysadmin',
    role: 'Admin',
    department: 'Test Operations',
    position: 'Test System Account',
    shared: true,
    capabilities: [...EVERYONE, ...ADMIN_APPS],
  },
};

export interface MeOverrides {
  /** Replaces the sample capability list. */
  capabilities?: readonly string[];
  forced?: ForcedState;
  shared_device?: boolean;
  user?: Partial<MeUser>;
  quick_actions?: string[];
}

function sorted(keys: readonly string[]): string[] {
  return [...new Set(keys)].sort();
}

/** A fresh `Me` for the role. Mutating it never changes another call's copy. */
export function meFixture(role: RoleName, overrides: MeOverrides = {}): Me {
  const spec = SPECS[role];
  const shared = overrides.shared_device ?? spec.shared;
  return {
    user: {
      id: spec.id,
      staff_id: spec.staffId,
      name: spec.name,
      role: spec.role,
      department: spec.department,
      position: spec.position,
      avatar_url: '',
      email: null,
      executive_office: false,
      ...overrides.user,
    },
    forced: overrides.forced ?? null,
    shared_device: shared,
    signin: { pin: shared ? 'unavailable' : 'none', passkeys: null, google: null, apple: null, prompt: null },
    capabilities: sorted(overrides.capabilities ?? spec.capabilities),
    quick_actions: overrides.quick_actions ?? [],
    versions: { me: 1, settings: 1 },
  };
}

/** The six fixture people as properties; every read builds a fresh copy. */
export const fixtures = {
  get admin(): Me {
    return meFixture('admin');
  },
  get hod(): Me {
    return meFixture('hod');
  },
  get hrHod(): Me {
    return meFixture('hrHod');
  },
  get employee(): Me {
    return meFixture('employee');
  },
  get security(): Me {
    return meFixture('security');
  },
  get sysadmin(): Me {
    return meFixture('sysadmin');
  },
} as const;

/** The staff id (what the person types at sign-in) of a role, for example `TEST0004` for the employee. */
export function staffIdOf(role: RoleName): string {
  return SPECS[role].staffId;
}

/** The role of a fixture staff id, or null for anybody else. */
export function roleOfStaffId(staffId: string): RoleName | null {
  const wanted = staffId.trim().toUpperCase();
  return ROLE_NAMES.find((role) => SPECS[role].staffId === wanted) ?? null;
}

/** The person block of a sign-in answer. */
export function sessionUserOf(me: Me): SessionUser {
  const { id, staff_id, name, role, department, position, avatar_url } = me.user;
  return { id, staff_id, name, role, department, position, avatar_url };
}

export interface LoginPayloadOptions {
  token: string;
  deviceSecret?: string | null;
  forced?: ForcedState;
}

/** What every sign-in method answers (plan 5.8, the portal's `LoginPayload::make`). */
export function loginPayloadFor(me: Me, options: LoginPayloadOptions): LoginPayload {
  return {
    token: options.token,
    token_type: 'Bearer',
    forced: options.forced ?? me.forced,
    device_secret: options.deviceSecret ?? null,
    shared_device: me.shared_device,
    user: sessionUserOf(me),
  };
}
