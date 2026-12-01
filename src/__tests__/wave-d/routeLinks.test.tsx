/**
 * D-APP-50, acceptance 1 (RouteLinksTest): every route string a Wave D module pushes resolves to a file under src/app.
 *
 * The modules were built in parallel and reach each other by route string only, so this test proves that every such string
 * leads somewhere. It scans the sources of the eleven modules (every string and template literal that is an app route: the
 * arguments of router.push, hrefs, route properties, helpers such as `go(...)`, and routes composed from a base such as
 * `${HOD_HOME}/${id}` or `${PERMISSIONS_ROUTE}/templates`, whose base the scanner resolves), runs every `links[].app` of the
 * manifests, and checks each result against the route files. Outbox paths are API paths and never start with /m/, so they are
 * not part of it. The composed routes are also pinned to an explicit list, and a composed template whose base cannot be
 * resolved fails the test unless it is a listed API URL.
 *
 * A route that points into a module of another wave which does not exist yet is "pending" with the wave that owns it, and the
 * row that links to it must be hidden in the app. No cross-wave target is pending in this build: the WiFi screen and the
 * password screen of Wave A and the City Ledger staff screen of Wave C all exist. The hidden-row tests below keep proving the
 * rule with a registry that lacks the owner module.
 *
 * The inbound direction is checked too: links other waves make into Wave D routes (for example to /m/activity_log/trail/...) must
 * resolve to route files.
 */
import { configure, fireEvent, screen } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { modules as generated } from '@/modules/index.gen';
import { ProfileScreen } from '@/modules/employee/screens/ProfileScreen';
import { installEmployeeRoutes, person } from '@/modules/employee/testing/fixtures';
import { GeneralScreen } from '@/modules/settings/core/screens/GeneralScreen';
import { renderSettingsScreen } from '@/modules/settings/core/testing/render';
import { createFakeServer, renderWithApp } from '@/testing';

import {
  WAVE_D_IDS,
  WAVE_D_MANIFESTS,
  moduleSourceFiles,
  otherModuleIds,
  routeFileExists,
  waveDCapList,
  type WaveDId,
} from './kit';
import { scanFiles } from './scan';

configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  resetNetMonitor();
});

// The task that built each module (wave-D.md section 7), for the message of a failure.
const OWNER: Record<WaveDId, string> = {
  employee: 'D-APP-01 / D-APP-02',
  department: 'D-APP-03',
  career: 'D-APP-04',
  survey: 'D-APP-05',
  league: 'D-APP-06 / D-APP-07',
  feed_settings: 'D-APP-08',
  guest_id: 'D-APP-09',
  guest_id_devices: 'D-APP-09',
  settings: 'D-APP-10 / D-APP-11 / D-APP-12',
  signin_admin: 'D-APP-13',
  activity_log: 'D-APP-14',
};

/** Everything installed in this build, as the shell would build it; a manifest that is not valid yet is left out, not thrown. */
const installedList = generated as readonly ModuleManifest[];
const installed = createRegistry(installedList, { strict: false, warn: () => undefined });

const SAMPLE_STAFF_ID = 'TP9001';
/** A web path as the sources hold it (`[x]` for a value) with a made-up staff ID for the value. */
const sampleWeb = (web: string) => web.replace(/\[x\]/g, SAMPLE_STAFF_ID);
const pathOf = (route: string) => route.split(/[?#]/)[0];
const moduleOf = (route: string) => /^\/m\/([a-z][a-z0-9_]*)/.exec(route)?.[1] ?? null;

// ---------------------------------------------------------------------------------------------------------
// What every module pushes
// ---------------------------------------------------------------------------------------------------------

const outbound = (() => {
  const routes: { module: WaveDId; file: string; line: number; route: string; composed: boolean }[] = [];
  const webPaths: { module: WaveDId; file: string; line: number; web: string }[] = [];
  const unresolved: { module: WaveDId; file: string; line: number; text: string }[] = [];
  for (const id of WAVE_D_IDS) {
    const scan = scanFiles(moduleSourceFiles(id));
    for (const found of scan.routes) {
      routes.push({ module: id, file: found.file, line: found.line, route: found.text, composed: found.composed === true });
    }
    for (const found of scan.webPaths) webPaths.push({ module: id, file: found.file, line: found.line, web: found.text });
    for (const found of scan.unresolved) unresolved.push({ module: id, file: found.file, line: found.line, text: found.text });
  }
  return { routes, webPaths, unresolved };
})();

const uniqueRoutes = [...new Set(outbound.routes.map((entry) => pathOf(entry.route)))].sort();

describe('the route strings in the sources of the eleven modules', () => {
  it('reads real sources: every module names its own entry, and the strings of the plan are among them', () => {
    expect(uniqueRoutes.length).toBeGreaterThanOrEqual(40);
    for (const id of WAVE_D_IDS) expect(outbound.routes.some((entry) => entry.module === id && moduleOf(entry.route) === id)).toBe(true);
    expect(uniqueRoutes).toEqual(
      expect.arrayContaining([
        '/m/employee/new',
        '/m/employee/[x]/edit',
        '/m/department',
        '/m/career/[x]/applicants/[x]',
        '/m/league/poster/[x]',
        '/m/settings/permissions/user/[x]',
        '/m/signin_admin/[x]',
        '/m/activity_log/signins',
        '/m/guest_id/register',
        '/(tabs)/home',
      ]),
    );
  });

  it.each(uniqueRoutes.map((route) => [route] as const))('%s resolves to a file under src/app (or is pending, below)', (route) => {
    if (routeFileExists(route)) return;
    // Not a file: only a target in another wave's module may be missing, and then it has to be on the pending list. A route of
    // a Wave D module with no file is a mistake of the task that owns that module, which the failure names.
    const module = moduleOf(route);
    const otherWave = module !== null && !(WAVE_D_IDS as readonly string[]).includes(module);
    const pendingRoutes = CROSS_WAVE.filter((target) => target.route !== undefined).map((target) => pathOf(target.route as string));
    expect({ route, pending: otherWave && pendingRoutes.includes(route), owner: otherWave ? 'another wave' : OWNER[module as WaveDId] }).toEqual({
      route,
      pending: true,
      owner: 'another wave',
    });
  });
});

/**
 * Every route a module composes from a base (`${BASE}/...`), with the file that composes it. A new composed route has to be added
 * here, so that it is seen and checked; one that the sources no longer compose has to be taken out.
 */
const COMPOSED_ROUTES: Record<string, readonly string[]> = {
  '/m/employee/hod/[x]': ['src/modules/employee/hod/routes.ts'],
  '/m/employee/hod/[x]/edit': ['src/modules/employee/hod/routes.ts'],
  '/m/settings/permissions/by-filter': ['src/modules/settings/permissions/screens/PermissionsScreen.tsx'],
  '/m/settings/permissions/templates': ['src/modules/settings/permissions/screens/PermissionsScreen.tsx'],
  '/m/settings/permissions/user/[x]': ['src/modules/settings/permissions/screens/PermissionsScreen.tsx'],
};

/** Composed templates whose base is not a route constant, with the reason they are not app routes. */
const NOT_ROUTES: Record<string, string> = {
  'src/modules/guest_id/api.ts: [x]/guest-id/photo?path=[x]': 'the absolute URL of a photo on the API host (env.apiBase)',
};

describe('the routes the modules compose from a base', () => {
  const composed = outbound.routes.filter((entry) => entry.composed);

  it('are exactly the listed ones, each composed in the listed file', () => {
    const found: Record<string, string[]> = {};
    for (const entry of composed) {
      const route = pathOf(entry.route);
      found[route] = [...new Set([...(found[route] ?? []), entry.file])].sort();
    }
    expect(found).toEqual(COMPOSED_ROUTES);
  });

  it.each(Object.keys(COMPOSED_ROUTES).map((route) => [route] as const))('%s resolves to a file under src/app', (route) => {
    expect({ route, file: routeFileExists(route) }).toEqual({ route, file: true });
  });

  it('leave no template behind whose base the scanner cannot resolve, except listed API URLs', () => {
    const left = outbound.unresolved.map((entry) => `${entry.file}: ${entry.text}`).sort();
    expect(left).toEqual(Object.keys(NOT_ROUTES).sort());
  });
});

describe('the web paths the modules resolve through the registry', () => {
  it('finds them in the sources (the employee profile and the Settings General screen)', () => {
    const webs = outbound.webPaths.map((entry) => `${entry.module}: ${entry.web}`).sort();
    expect(webs).toEqual(['employee: /admin/city-ledger/staff/[x]', 'settings: /change/password']);
  });

  it.each(outbound.webPaths.map((entry) => [entry.module, entry.web] as const))(
    '%s: %s leads to an existing route, or is listed as pending below with the wave that owns it',
    (_module, web) => {
      const route = installed.resolveWebUrl(sampleWeb(web));
      const listed = CROSS_WAVE.some((target) => target.web === sampleWeb(web));
      // A route the registry gives must be a file; no route is fine only for a listed, pending target.
      if (route !== null) expect({ web, route, file: routeFileExists(route) }).toEqual({ web, route, file: true });
      else expect({ web, listed }).toEqual({ web, listed: true });
    },
  );
});

describe('the links[].app of the manifests', () => {
  const links = WAVE_D_MANIFESTS.flatMap((manifest) => (manifest.links ?? []).map((link) => ({ id: manifest.id, web: link.web, app: link.app })));

  it('has at least one link for each module that has a website page', () => {
    const withLinks = new Set(links.map((link) => link.id));
    for (const id of ['employee', 'department', 'career', 'survey', 'league', 'feed_settings', 'guest_id', 'guest_id_devices', 'settings', 'activity_log']) {
      expect(withLinks.has(id)).toBe(true);
    }
  });

  it.each(links.map((link) => [link.id, link.web] as const))('%s: %s gives a route that is a file, inside its own module', (id, web) => {
    const link = links.find((entry) => entry.id === id && entry.web === web)!;
    const params = Object.fromEntries([...web.matchAll(/:([A-Za-z]+)/g)].map((match) => [match[1], '42']));
    const route = link.app(params);
    expect(route).toMatch(new RegExp(`^/m/${id}(/|\\?|$)`));
    expect({ route, file: routeFileExists(route) }).toEqual({ route, file: true });
  });
});

// ---------------------------------------------------------------------------------------------------------
// Targets in other waves
// ---------------------------------------------------------------------------------------------------------

interface CrossWaveTarget {
  /** Where the link is, in words. */
  from: string;
  /** An app route the module pushes by string, or the web path it resolves through the registry. */
  route?: string;
  web?: string;
  /** The wave that builds the target. */
  owner: string;
}

/**
 * The links from a Wave D module into a module of another wave (wave-D.md section 5.1 and 5.8; open risk 9). Each is "resolved"
 * when its target exists in this build, and "pending" (with the owner) when it does not; a pending target must have its row hidden.
 */
const CROSS_WAVE: CrossWaveTarget[] = [
  { from: 'Employee profile · Access · WiFi access', route: '/m/wifi/admin/user/[x]', owner: 'Wave A · wifi' },
  { from: 'Employee profile · Access · City ledger', web: `/admin/city-ledger/staff/${SAMPLE_STAFF_ID}`, owner: 'Wave C · city_ledger (CL-06 staff page)' },
  { from: 'Settings · General · My password', web: '/change/password', owner: 'Wave A · profile (password screen)' },
];

/** What a target leads to in this build: the route file, or null while the owner has not built it. */
function targetState(target: CrossWaveTarget): { route: string | null; file: boolean } {
  const route = target.route ?? installed.resolveWebUrl(target.web as string);
  return { route, file: route !== null && routeFileExists(route) };
}

describe('links into the modules of other waves', () => {
  it.each(CROSS_WAVE.map((target) => [target.from, target.owner] as const))('%s: names the wave that owns the target (%s)', (from, owner) => {
    expect(owner).toMatch(/^Wave [A-C] · /);
    expect(from.length).toBeGreaterThan(0);
  });

  it('is complete: every web path the sources resolve is on the list, and the list holds nothing the sources no longer use', () => {
    const resolved = outbound.webPaths.map((entry) => sampleWeb(entry.web)).sort();
    const listed = CROSS_WAVE.filter((target) => target.web !== undefined).map((target) => target.web as string).sort();
    expect(listed).toEqual(resolved);
    const pushed = outbound.routes.map((entry) => pathOf(entry.route));
    for (const target of CROSS_WAVE.filter((entry) => entry.route !== undefined)) expect(pushed).toContain(pathOf(target.route as string));
  });

  it.each(CROSS_WAVE.map((target) => [target.from] as const))('%s: leads to a route file, or is pending with its owner', (from) => {
    const target = CROSS_WAVE.find((entry) => entry.from === from)!;
    const state = targetState(target);
    // Either the owner has built it (a route that is a file), or it has not (no route at all). Never a route with no file.
    expect({ from, owner: target.owner, route: state.route, ok: state.route === null || state.file }).toEqual({
      from,
      owner: target.owner,
      route: state.route,
      ok: true,
    });
  });

  it('shows what has landed: the WiFi staff screen and the password screen of Wave A are route files', () => {
    expect(routeFileExists('/m/wifi/admin/user/TP9001')).toBe(true);
    expect(installed.resolveWebUrl('/change/password')).toBe('/m/profile/password');
    expect(routeFileExists('/m/profile/password')).toBe(true);
  });
});

describe('links that other waves make into the routes of Wave D', () => {
  const inbound = otherModuleIds().flatMap((id) => {
    const scan = scanFiles(moduleSourceFiles(id));
    return scan.routes
      .filter((found) => (WAVE_D_IDS as readonly string[]).includes(moduleOf(found.text) ?? ''))
      .map((found) => ({ from: `${found.file}:${found.line}`, route: pathOf(found.text) }));
  });

  it('resolve to route files (for example the activity trail of a trip, event or attendance sheet)', () => {
    expect(inbound.filter((entry) => !routeFileExists(entry.route)).map((entry) => `${entry.route} in ${entry.from}`)).toEqual([]);
  });

  it('has a route file for the trail screen those waves may link to, for each subject type', () => {
    for (const type of ['trip', 'event', 'attendance_sheet']) expect(routeFileExists(`/m/activity_log/trail/${type}/12`)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------
// The rows that link to them
// ---------------------------------------------------------------------------------------------------------

/** Manifests of the real modules a row may point at, when this build has them. */
const realOthers = ['profile', 'wifi', 'city_ledger'].map((id) => installed.get(id)).filter((manifest): manifest is ModuleManifest => manifest !== undefined);

/** A City Ledger module as Wave C will map it: the staff page of the website goes to the staff screen of the app. */
const CITY_LEDGER_LANDED = fakeManifest('city_ledger', {
  links: [{ web: '/admin/city-ledger/staff/:staffId', app: (params) => `/m/city_ledger/admin/${params.staffId}` }],
});

async function openProfile(manifests: readonly ModuleManifest[], sections: Partial<Record<'signin_methods' | 'permissions' | 'wifi' | 'city_ledger', boolean>>) {
  const server = createFakeServer();
  installEmployeeRoutes(server, [person(1, { sections: { signin_methods: false, permissions: false, wifi: false, city_ledger: false, ...sections } })]);
  const app = await renderWithApp(<ProfileScreen id="501" />, { session: 'hrHod', caps: waveDCapList('hrHod'), server, manifests });
  await screen.findByTestId('profile-name');
  return app;
}

describe('the City ledger row of the employee profile (Wave C; hidden whenever the registry lacks the owner module)', () => {
  it('is hidden while no installed module maps the staff page of the website, though the answer says the section applies', async () => {
    await openProfile(WAVE_D_MANIFESTS, { city_ledger: true });
    expect(screen.queryByTestId('profile-access-city-ledger')).toBeNull();
    expect(screen.queryByText('City ledger')).toBeNull();
  });

  it('is shown and opens the staff screen once the owner maps it, and that screen is a route file', async () => {
    const app = await openProfile([...WAVE_D_MANIFESTS, CITY_LEDGER_LANDED], { city_ledger: true });
    await fireEvent.press(await screen.findByTestId('profile-access-city-ledger'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/city_ledger/admin/TP9001');
    expect(routeFileExists('/m/city_ledger/admin/TP9001')).toBe(true);
  });

  it('follows the registry of this build: shown exactly when the installed City Ledger module maps the page', async () => {
    const manifests = [...WAVE_D_MANIFESTS, ...realOthers];
    const route = createRegistry(manifests, { strict: false, warn: () => undefined }).resolveWebUrl(`/admin/city-ledger/staff/${SAMPLE_STAFF_ID}`);
    const app = await openProfile(manifests, { city_ledger: true });
    expect(screen.queryByTestId('profile-access-city-ledger') !== null).toBe(route !== null);
    if (route !== null) {
      await fireEvent.press(screen.getByTestId('profile-access-city-ledger'));
      expect(app.router?.push).toHaveBeenCalledWith(route);
      expect(routeFileExists(route)).toBe(true);
    }
  });

  it('is never shown when the answer says the section does not apply, whatever the registry knows', async () => {
    await openProfile([...WAVE_D_MANIFESTS, CITY_LEDGER_LANDED], { city_ledger: false });
    expect(screen.queryByTestId('profile-access-city-ledger')).toBeNull();
  });
});

describe('the WiFi access row of the employee profile (Wave A, built)', () => {
  it('opens the staff WiFi screen of Wave A, which is a route file of this build', async () => {
    const app = await openProfile([...WAVE_D_MANIFESTS, ...realOthers], { wifi: true });
    await fireEvent.press(await screen.findByTestId('profile-access-wifi'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/wifi/admin/user/TP9001');
    expect(routeFileExists('/m/wifi/admin/user/TP9001')).toBe(true);
    expect(installed.has('wifi')).toBe(true);
  });

  it('is hidden when the answer says the section does not apply', async () => {
    await openProfile([...WAVE_D_MANIFESTS, ...realOthers], { wifi: false });
    expect(screen.queryByTestId('profile-access-wifi')).toBeNull();
  });
});

describe('the My password row of Settings · General (Wave A)', () => {
  it('is hidden when no installed module maps the password page of the website', async () => {
    await renderSettingsScreen(<GeneralScreen />, { manifests: WAVE_D_MANIFESTS });
    expect(await screen.findByTestId('general-departments')).toBeTruthy();
    expect(screen.queryByTestId('general-password')).toBeNull();
  });

  it('is shown with the real Profile module of this build, opens its password screen, and that is a route file', async () => {
    const manifests = [...WAVE_D_MANIFESTS, ...realOthers];
    const route = createRegistry(manifests, { strict: false, warn: () => undefined }).resolveWebUrl('/change/password');
    const app = await renderSettingsScreen(<GeneralScreen />, { manifests });
    await screen.findByTestId('general-departments');
    expect(screen.queryByTestId('general-password') !== null).toBe(route !== null);
    expect(route).toBe('/m/profile/password');
    await fireEvent.press(screen.getByTestId('general-password'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/profile/password');
    expect(routeFileExists('/m/profile/password')).toBe(true);
  });

  it('always shows the Departments row, which opens the Departments module by route', async () => {
    const app = await renderSettingsScreen(<GeneralScreen />, { manifests: WAVE_D_MANIFESTS });
    await fireEvent.press(await screen.findByTestId('general-departments'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/department');
    expect(routeFileExists('/m/department')).toBe(true);
  });
});
