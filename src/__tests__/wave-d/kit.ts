/**
 * Small helpers shared by the Wave D integration tests (D-APP-50): the eleven manifests, the capability sets the server grants
 * to each fixture role for this wave, and the route files of src/app. No rendering happens here.
 *
 * A file inside `__tests__` is also run by Jest as a test, so this one ends with a short self-test that is registered only when
 * Jest runs this very file; when another test imports it, nothing is registered.
 *
 * Everything here is made up (TEST0001 style people). The capability rules copy the server's capability classes
 * (App\Services\Access\Modules\*Capabilities, wave-D.md section 5); `ManifestsTest` pins the keys the screens ask for against
 * `ALL_WAVE_D_CAPS`, so a key the server never grants cannot slip into a screen.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { ModuleManifest } from '@/lib/modules';
import activityLog from '@/modules/activity_log/module';
import career from '@/modules/career/module';
import department from '@/modules/department/module';
import employee from '@/modules/employee/module';
import feedSettings from '@/modules/feed_settings/module';
import guestId from '@/modules/guest_id/module';
import guestIdDevices from '@/modules/guest_id_devices/module';
import league from '@/modules/league/module';
import settings from '@/modules/settings/module';
import signinAdmin from '@/modules/signin_admin/module';
import survey from '@/modules/survey/module';
import { meFixture, type RoleName } from '@/testing/fixtures';

export const ROOT = path.resolve(__dirname, '..', '..', '..');
export const SRC_DIR = path.join(ROOT, 'src');
export const APP_DIR = path.join(SRC_DIR, 'app');
export const MODULES_DIR = path.join(SRC_DIR, 'modules');
export const PLAN_FILE = path.join(ROOT, 'docs', 'plans', 'wave-D.md');

export const WAVE_D_IDS = [
  'employee',
  'department',
  'career',
  'survey',
  'league',
  'feed_settings',
  'guest_id',
  'guest_id_devices',
  'settings',
  'signin_admin',
  'activity_log',
] as const;
export type WaveDId = (typeof WAVE_D_IDS)[number];

/** The eleven manifests, as the module files export them. */
export const WAVE_D_MANIFESTS: ModuleManifest[] = [
  employee,
  department,
  career,
  survey,
  league,
  feedSettings,
  guestId,
  guestIdDevices,
  settings,
  signinAdmin,
  activityLog,
];

/** The modules that have a launcher tile in this wave (wave-D.md section 1): the other four are reached from inside others. */
export const TILE_IDS: readonly WaveDId[] = ['employee', 'career', 'survey', 'league', 'guest_id', 'guest_id_devices', 'settings'];

/** wave-D.md section 4.3 rule 2: the modules whose data never goes to the disk. */
export const NO_PERSIST_IDS: readonly WaveDId[] = ['employee', 'survey', 'guest_id', 'guest_id_devices', 'signin_admin', 'activity_log'];

// ---------------------------------------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------------------------------------

/**
 * Every capability key the eleven server capability classes can grant (wave-D.md section 5). The `.menu` keys of
 * `department`, `feed_settings`, `signin_admin` and `activity_log` are not here: the server never grants them, which is why
 * those four modules have no launcher tile.
 */
export const ALL_WAVE_D_CAPS: readonly string[] = [
  'league.access',
  'league.menu',
  'league.edit',
  'employee.access',
  'employee.menu',
  'employee.hr',
  'employee.hod',
  'employee.admin_fields',
  'employee.password_custom',
  'department.access',
  'department.manage',
  'career.access',
  'career.manage',
  'career.menu',
  'survey.access',
  'survey.manage',
  'survey.menu',
  'feed_settings.access',
  'guest_id.access',
  'guest_id.menu',
  'guest_id_devices.access',
  'guest_id_devices.menu',
  'settings.access',
  'settings.menu',
  'settings.email_auth',
  'signin_admin.access',
  'activity_log.access',
  'activity_log.trail',
];

export interface CapOptions {
  /** The person has the `survey_management` flag. Default: the Admin test accounts and the HR head do (see `waveDCaps`). */
  surveyManagement?: boolean;
  /** The person has the `guestid_access` flag. Admins have Guest ID without it. */
  guestIdAccess?: boolean;
  /** The person is on the league editor allowlist. */
  leagueEditor?: boolean;
}

/**
 * What the server grants to a fixture role for the eleven modules of this wave, with every `mobile_menu.*` switch on.
 *
 *   league         everyone: access and menu; `league.edit` only on the allowlist
 *   employee       role HOD or Admin: access, hod, menu; HR (Admin or HR head): hr; Admin: admin_fields; sysadmin: password_custom
 *   department     HR: access, manage (never a menu key)
 *   career         HR: access, manage, menu
 *   survey         the `survey_management` flag, the sysadmin account, the HR head: access, manage, menu
 *   feed_settings  role Admin: access
 *   guest_id       the `guestid_access` flag or role Admin: access, menu
 *   guest_id_devices  role Admin: access, menu
 *   settings       role Admin: access, menu, email_auth
 *   signin_admin   the sysadmin account: access
 *   activity_log   role Admin: access, trail
 *
 * The `admin` test account holds `survey_management`, like the plan's fixtures (the Admin list contains every HR key).
 */
export function waveDCaps(role: RoleName, options: CapOptions = {}): string[] {
  const admin = role === 'admin' || role === 'sysadmin';
  const hod = role === 'hod' || role === 'hrHod';
  const hr = admin || role === 'hrHod';
  const sysadmin = role === 'sysadmin';
  const surveyManager = options.surveyManagement ?? (admin || role === 'hrHod');
  const caps: string[] = ['league.access', 'league.menu'];

  if (options.leagueEditor) caps.push('league.edit');
  if (admin || hod) caps.push('employee.access', 'employee.hod', 'employee.menu');
  if (hr) caps.push('employee.hr', 'department.access', 'department.manage', 'career.access', 'career.manage', 'career.menu');
  if (role === 'admin' || sysadmin) caps.push('employee.admin_fields');
  if (sysadmin) caps.push('employee.password_custom', 'signin_admin.access');
  if (surveyManager) caps.push('survey.access', 'survey.manage', 'survey.menu');
  if (admin) {
    caps.push('feed_settings.access', 'guest_id_devices.access', 'guest_id_devices.menu');
    caps.push('settings.access', 'settings.menu', 'settings.email_auth', 'activity_log.access', 'activity_log.trail');
  }
  if (admin || options.guestIdAccess) caps.push('guest_id.access', 'guest_id.menu');
  return [...new Set(caps)].sort();
}

const isWaveDKey = (key: string) => (WAVE_D_IDS as readonly string[]).includes(key.split('.')[0]);

/**
 * The capability list of a fixture person for a Wave D test: the fixture's own list with every key of the eleven modules
 * taken out (the fixtures are samples, and `settings.menu` is in the sample of every role), then the server's grants.
 */
export function waveDCapList(role: RoleName, options: CapOptions = {}): string[] {
  const rest = meFixture(role).capabilities.filter((key) => !isWaveDKey(key));
  return [...new Set([...rest, ...waveDCaps(role, options)])].sort();
}

/** `Me` for a fixture role with the capabilities above, ready to pass as `session`. */
export function waveDMe(role: RoleName, options: CapOptions = {}) {
  return meFixture(role, { capabilities: waveDCapList(role, options) });
}

// ---------------------------------------------------------------------------------------------------------
// Route files
// ---------------------------------------------------------------------------------------------------------

const isParam = (segment: string) => /^(\{.+\}|:.+|\[.+\])$/.test(segment);

function exists(dir: string, segments: readonly string[]): boolean {
  if (segments.length === 0) return fs.existsSync(path.join(dir, 'index.tsx'));
  const [head, ...rest] = segments;
  const names = fs.readdirSync(dir);
  const dynamic = names.filter((name) => /^\[.+\]/.test(name));
  // A named entry first; a `[param]` entry for a placeholder, and also for a concrete value such as 42.
  const matches = isParam(head) ? dynamic : [...names.filter((name) => name === head || name === `${head}.tsx`), ...dynamic];
  return matches.some((name) => {
    if (name.endsWith('.tsx')) return rest.length === 0;
    const full = path.join(dir, name);
    return fs.statSync(full).isDirectory() && exists(full, rest);
  });
}

/**
 * True when an app route (`/m/career/42/applicants`, `/m/league/poster/[x]`, `/(tabs)/home`) is a file of src/app: a static
 * name first, then a `[param]` entry, down to an `index.tsx` or a named file. A query, a fragment and a trailing slash are
 * ignored. A placeholder segment (`[x]`, `:id`) matches any `[param]` entry.
 */
export function routeFileExists(route: string): boolean {
  const clean = route.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!clean.startsWith('/')) return false;
  return exists(APP_DIR, clean.split('/').filter(Boolean));
}

// ---------------------------------------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------------------------------------

/** True for a file the tests, fixtures and fake portals live in: they never run in the app. */
function isTestSupport(file: string): boolean {
  const normal = file.replace(/\\/g, '/');
  return /\/(__tests__|testing)\//.test(normal) || /\.(test|testing|spec)\.[tj]sx?$/.test(normal);
}

/** Every `.ts` and `.tsx` file of a module that runs in the app (not its tests, fixtures or fake portals), as absolute paths. */
export function moduleSourceFiles(id: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name) && !isTestSupport(full)) out.push(full);
    }
  };
  const root = path.join(MODULES_DIR, id);
  if (fs.existsSync(root)) walk(root);
  return out.sort();
}

/** The ids of every module folder of src/modules that is not part of Wave D. */
export function otherModuleIds(): string[] {
  return fs
    .readdirSync(MODULES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !(WAVE_D_IDS as readonly string[]).includes(entry.name))
    .map((entry) => entry.name)
    .sort();
}

/** True when Jest is running `file` itself (not a test that imports it). */
export function runsAsOwnTest(file: string): boolean {
  const testPath = (typeof expect !== 'undefined' ? expect.getState().testPath : '') ?? '';
  return testPath.replace(/\\/g, '/').endsWith(`/${file}`);
}

if (runsAsOwnTest('kit.ts')) {
  describe('the helpers of the Wave D tests', () => {
    it('finds static, [param] and tab route files and refuses a route that has none', () => {
      expect(routeFileExists('/m/career')).toBe(true);
      expect(routeFileExists('/m/career/42/applicants/7')).toBe(true);
      expect(routeFileExists('/m/league/poster/[x]')).toBe(true);
      expect(routeFileExists('/m/settings/permissions?select=1')).toBe(true);
      expect(routeFileExists('/(tabs)/home')).toBe(true);
      expect(routeFileExists('/m/career/42/nothing')).toBe(false);
      expect(routeFileExists('/m/nothing')).toBe(false);
      expect(routeFileExists('careers')).toBe(false);
    });

    it('lists the sources of a module without its tests and fake portals', () => {
      const files = moduleSourceFiles('survey').map((file) => file.replace(/\\/g, '/'));
      expect(files.some((file) => file.endsWith('/survey/module.ts'))).toBe(true);
      expect(files.some((file) => /__tests__|\/testing\//.test(file))).toBe(false);
    });

    it('gives each role the capabilities of its server class', () => {
      expect(waveDCaps('employee')).toEqual(['league.access', 'league.menu']);
      expect(waveDCaps('hod')).toContain('employee.menu');
      expect(waveDCaps('hod')).not.toContain('employee.hr');
      expect(waveDCaps('hrHod')).toEqual(expect.arrayContaining(['employee.hr', 'career.menu', 'survey.menu', 'department.manage']));
      expect(waveDCaps('admin')).toEqual(expect.arrayContaining(['settings.menu', 'guest_id.menu', 'guest_id_devices.menu']));
      expect(waveDCaps('admin')).not.toContain('signin_admin.access');
      expect(waveDCaps('sysadmin')).toEqual(expect.arrayContaining(['signin_admin.access', 'employee.password_custom']));
      expect(waveDCaps('admin', { surveyManagement: false })).not.toContain('survey.menu');
      for (const role of ['employee', 'hod', 'hrHod', 'admin', 'security', 'sysadmin'] as RoleName[]) {
        for (const key of waveDCaps(role, { leagueEditor: true })) expect(ALL_WAVE_D_CAPS).toContain(key);
      }
    });

    it('takes the sample Wave D keys out of the fixture list', () => {
      expect(waveDCapList('employee')).not.toContain('settings.menu');
      expect(waveDCapList('employee')).toContain('me.access');
    });
  });
}
