/**
 * C-INT-01 acceptance 3. The table comes from the nine Wave C push route classes of the portal, copied into
 * pushRoutes.fixture.json so that this suite runs where only the app repo is checked out (CI, the TestFlight lane).
 * resolveLink with data.route, and again with only data.url, must open an existing screen, and the manifest's web
 * links must agree with each class's byUrl map. When the portal clone is next to this repo, one more case checks
 * that the copy still equals what the PHP classes say.
 */
import fs from 'node:fs';
import path from 'node:path';

import { resolveLink } from '@/lib/links';
import { createCaps } from '@/lib/modules';

import { PORTAL_ROUTES, fill, linkDeps, ownerOf, registry, routeFileExists } from './kit';
import pushRoutes from './pushRoutes.fixture.json';

interface PushClass {
  file: string;
  types: string[];
  /** [web path, app route] pairs. */
  byUrl: string[][];
}

const CLASSES: Record<string, PushClass> = pushRoutes.classes;

/**
 * Routes the classes build in code rather than in the byUrl array. The type names are those of the fixture; each path
 * literal is checked against the PHP source when the clone is present.
 */
const TYPE_ROUTE: Record<string, { route: string; url: string }> = {
  housekeeping_log_reminder: { route: '/m/hk?remind=morning', url: '/housekeeping' },
  housekeeping_log_notice: { route: '/m/hk/admin/log-status?date=2026-11-26&slot=morning', url: '/housekeeping/admin/log-status' },
  housekeeping_log_summary: { route: '/m/hk/admin/log-status?date=2026-11-26&slot=morning', url: '/housekeeping/admin/log-status' },
  attendance_sheet_submitted: { route: '/m/attendance/review/42', url: '/attendance-sheets/42' },
  attendance_sheet_signed: { route: '/m/attendance/42', url: '/attendance-sheets/42' },
  attendance_sheet_sent_back: { route: '/m/attendance/42', url: '/attendance-sheets/42' },
  attendance_sheet_returned: { route: '/m/attendance/42', url: '/attendance-sheets/42' },
  accommodation_assigned: { route: '/m/my_room', url: '/my-room' },
  accommodation_removed: { route: '/m/my_room', url: '/my-room' },
  accommodation_leader: { route: '/m/my_room', url: '/my-room' },
  city_ledger_purchase: { route: '/m/city_ledger', url: '/city-ledger' },
  city_ledger_limit_exceeded: { route: '/m/city_ledger', url: '/city-ledger' },
  city_ledger_new_purchase_over_limit: { route: '/m/city_ledger', url: '/city-ledger' },
  service_charge_updated: { route: '/m/service_charge', url: '/service-charge' },
};

/** Section 15 owner for the screen a push opens. Feature folders win over the module root. */
function ownerForApp(route: string): string {
  const screen = route.split('?')[0];
  if (screen.startsWith('/m/hk/admin')) return ownerOf('hk/admin/');
  if (screen.startsWith('/m/hk/minibar')) return ownerOf('hk/minibar/');
  if (screen.startsWith('/m/audit/run') || screen.startsWith('/m/audit/report')) return ownerOf('audit/runner/');
  if (screen.startsWith('/m/audit/actions') || screen.startsWith('/m/audit/issues') || screen.startsWith('/m/audit/investigations')) return ownerOf('audit/work/');
  if (screen.startsWith('/m/audit/templates')) return ownerOf('audit/templates/');
  if (screen.startsWith('/m/audit/analytics') || screen.startsWith('/m/audit/activity')) return ownerOf('audit/insights/');
  if (screen.startsWith('/m/audit/schedules') || screen.startsWith('/m/audit/assets') || screen.startsWith('/m/audit/training') || screen.startsWith('/m/audit/settings')) {
    return ownerOf('audit/manage/');
  }
  if (screen.startsWith('/m/fsms/reports') || screen.startsWith('/m/fsms/settings')) return ownerOf('fsms/admin/');
  if (screen.startsWith('/m/attendance/review') || screen.startsWith('/m/attendance/hr')) return ownerOf('attendance/review/');
  return ownerOf(`${screen.split('/')[2] ?? ''}/`);
}

function gap(route: string, text: string): string {
  return `${text} (owner ${ownerForApp(route)})`;
}

// ------------------------------------------------------------------ reading the PHP classes (only when the clone is present)

function parseByUrl(source: string): string[][] {
  const body = source.slice(source.indexOf('function byUrl'));
  return [...body.matchAll(/'(\/[^']*)'\s*=>\s*'(\/m\/[^']*)'/g)].map((match) => [match[1], match[2]]);
}

function parseTypes(source: string): string[] {
  const start = source.indexOf('function byType');
  const end = source.indexOf('function byUrl');
  const body = source.slice(start, end);
  const returned = body.slice(Math.max(body.indexOf('return ['), 0));
  const names = new Set<string>();
  for (const match of returned.matchAll(/'([a-z][a-z0-9_]*)'\s*=>/g)) names.add(match[1]);
  const types = source.match(/const TYPES = \[([\s\S]*?)\];/);
  if (types) for (const match of types[1].matchAll(/'([a-z][a-z0-9_]*)'/g)) names.add(match[1]);
  return [...names].sort();
}

const withPortal = fs.existsSync(PORTAL_ROUTES) ? it : it.skip;

describe('Wave C push routes', () => {
  const urls = Object.entries(CLASSES).flatMap(([id, item]) => item.byUrl.map(([web, app]) => ({ file: item.file, id, web, app })));
  const types = Object.values(CLASSES)
    .flatMap((item) => item.types)
    .sort();

  it('the fixture holds the nine classes', () => {
    expect(Object.keys(CLASSES).sort()).toEqual(
      ['accommodation', 'attendance', 'audit', 'city_ledger', 'fsms', 'hk', 'service_charge', 'ta_mentions', 'transport'].sort(),
    );
  });

  it('every byUrl pair agrees with the manifest and opens an existing screen', () => {
    expect(urls.length).toBeGreaterThan(10);
    const gaps: string[] = [];
    for (const pair of urls) {
      const web = fill(pair.web);
      const app = fill(pair.app);
      const resolved = registry.resolveWebUrl(web);
      if (resolved !== app) gaps.push(gap(app, `${pair.file} ${pair.web}: manifest ${String(resolved)}, portal ${app}`));
      if (!routeFileExists(app)) gaps.push(gap(app, `${pair.file} ${app} has no screen file`));
      const byRoute = resolveLink({ route: app, url: web }, linkDeps);
      const byUrlOnly = resolveLink({ url: web }, linkDeps);
      if (!('route' in byRoute) || byRoute.route !== app) gaps.push(gap(app, `${pair.file} data.route ${app} resolved ${JSON.stringify(byRoute)}`));
      if (!('route' in byUrlOnly) || byUrlOnly.route !== app) gaps.push(gap(app, `${pair.file} data.url ${web} resolved ${JSON.stringify(byUrlOnly)}`));
    }
    expect(gaps).toEqual([]);
  });

  it('every notification type of the classes opens an existing screen', () => {
    expect(types).toEqual(Object.keys(TYPE_ROUTE).sort());
    const gaps: string[] = [];
    for (const [type, sample] of Object.entries(TYPE_ROUTE)) {
      if (!routeFileExists(sample.route)) gaps.push(gap(sample.route, `${type}: ${sample.route} has no screen file`));
      const byRoute = resolveLink({ type, route: sample.route, url: sample.url }, linkDeps);
      const byUrlOnly = resolveLink({ type, url: sample.url }, linkDeps);
      if (!('route' in byRoute) || byRoute.route !== sample.route) gaps.push(gap(sample.route, `${type} data.route resolved ${JSON.stringify(byRoute)}`));
      if (!('route' in byUrlOnly) || !routeFileExists(byUrlOnly.route)) gaps.push(gap(sample.route, `${type} data.url resolved ${JSON.stringify(byUrlOnly)}`));
    }
    expect(gaps).toEqual([]);
  });

  it('a push for a module the person cannot open falls back to the inbox', () => {
    const none = { resolveWebUrl: registry.resolveWebUrl, can: createCaps([]).can };
    for (const pair of urls) {
      expect(resolveLink({ route: fill(pair.app), url: fill(pair.web) }, none)).toEqual({ fallback: 'inbox' });
    }
  });

  withPortal('the fixture equals the PHP classes of the portal clone, and each type route is in its class', () => {
    const gaps: string[] = [];
    const sources: string[] = [];
    for (const [id, item] of Object.entries(CLASSES)) {
      const source = fs.readFileSync(path.join(PORTAL_ROUTES, item.file), 'utf8');
      sources.push(source);
      expect({ id, types: parseTypes(source), byUrl: parseByUrl(source) }).toEqual({ id, types: item.types, byUrl: item.byUrl });
    }
    const joined = sources.join('\n');
    for (const [type, sample] of Object.entries(TYPE_ROUTE)) {
      const pathOnly = sample.route.split('?')[0];
      // An id is concatenated in PHP (`'/m/attendance/' . $id`), so the sample's 42 is not in the source.
      const literal = pathOnly.endsWith('/42') ? pathOnly.slice(0, -2) : pathOnly;
      if (!joined.includes(literal)) gaps.push(gap(sample.route, `${type}: ${literal} is not in the portal class`));
    }
    expect(gaps).toEqual([]);
  });
});
