/**
 * Shared helpers for the Wave C integration tests. This file is a Jest suite only for the
 * matcher check below; the other files import it.
 */
import fs from 'node:fs';
import path from 'node:path';

import { configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createCaps, createRegistry, type ModuleManifest } from '@/lib/modules';
import accommodation from '@/modules/accommodation/module';
import attendance from '@/modules/attendance/module';
import audit from '@/modules/audit/module';
import cityLedger from '@/modules/city_ledger/module';
import fsms from '@/modules/fsms/module';
import hk from '@/modules/hk/module';
import myRoom from '@/modules/my_room/module';
import serviceCharge from '@/modules/service_charge/module';
import taMentions from '@/modules/ta_mentions/module';
import transport from '@/modules/transport/module';
import { createFakeServer, type FakeServer } from '@/testing';

export const APP_M = path.resolve(__dirname, '..', '..', 'app', 'm');
export const FIXTURE_FILE = path.join(__dirname, 'routes.fixture.json');
export const PLAN_FILE = path.resolve(__dirname, '..', '..', '..', 'docs', 'plans', 'wave-C.md');
export const WAVE_A_FILE = path.resolve(__dirname, '..', '..', '..', 'docs', 'plans', 'wave-A.md');
/** The portal clone next to this repo. Only optional, clone-only cases read it: CI and the TestFlight lane check out the app alone. */
export const PORTAL_ROOT = path.resolve(__dirname, '..', '..', '..', '..', 'CoraFlow-portal');
export const PORTAL_ROUTES = path.join(PORTAL_ROOT, 'app', 'Services', 'V1', 'Push', 'Routes');
export const PORTAL_ROUTE_EXPORT = path.join(PORTAL_ROOT, 'docs', 'coraflow-native', 'api-v1', 'wave-c-routes.json');

export const WAVE_C_IDS = [
  'hk',
  'audit',
  'fsms',
  'attendance',
  'transport',
  'accommodation',
  'my_room',
  'city_ledger',
  'service_charge',
  'ta_mentions',
] as const;

/** Keys a notice may name besides its own module: Home, the shell's counts, and the Feed. */
export const SEAM_KEYS = new Set(['home', 'notification', 'inbox', 'feed']);

export const MANIFESTS: ModuleManifest[] = [
  hk,
  audit,
  fsms,
  attendance,
  transport,
  accommodation,
  myRoom,
  cityLedger,
  serviceCharge,
  taMentions,
];

export const registry = createRegistry(MANIFESTS, { strict: true });
export const accessCaps = createCaps(MANIFESTS.map((manifest) => `${manifest.id}.access`));
export const linkDeps = { resolveWebUrl: registry.resolveWebUrl, can: accessCaps.can };

const isParam = (segment: string) => /^(\{.+\}|:.+|\[.+\])$/.test(segment);

function exists(dir: string, segments: readonly string[]): boolean {
  if (segments.length === 0) return fs.existsSync(path.join(dir, 'index.tsx'));
  const [head, ...rest] = segments;
  const names = fs.readdirSync(dir);
  const dynamic = names.filter((name) => /^\[.+\]/.test(name));
  const matches = isParam(head) ? dynamic : [...names.filter((name) => name === head || name === `${head}.tsx`), ...dynamic];
  return matches.some((name) => {
    if (name.endsWith('.tsx')) return rest.length === 0;
    const full = path.join(dir, name);
    return fs.statSync(full).isDirectory() && exists(full, rest);
  });
}

/** True when `/m/...` is a file under src/app/m. The query string is ignored. */
export function routeFileExists(route: string): boolean {
  const clean = route.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!clean.startsWith('/m/')) return false;
  return exists(APP_M, clean.split('/').filter(Boolean).slice(1));
}

/** Puts 42 in every `:param` of a web or app pattern. */
export function fill(pattern: string): string {
  return pattern.replace(/:([A-Za-z]+)/g, '42');
}

const VERBS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
type Verb = (typeof VERBS)[number];

export interface FixtureRoute {
  method: Verb;
  pattern: string;
  regex: RegExp;
}

function compile(pattern: string): RegExp {
  const source = pattern
    .replace(/\/+$/, '')
    .split('/')
    .map((part) => (part.startsWith(':') ? '([^/]+)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${source}/?$`);
}

/** The method + path pairs of routes.fixture.json, with `{id}` written as `:id` and `api/v1` removed. */
export function loadFixture(): FixtureRoute[] {
  const rows = JSON.parse(fs.readFileSync(FIXTURE_FILE, 'utf8')) as { methods: string[]; uri: string }[];
  const out: FixtureRoute[] = [];
  for (const row of rows) {
    const pattern = `/${row.uri.replace(/^api\/v1\/?/, '').replace(/\{([^}]+)\}/g, ':$1')}`;
    for (const method of row.methods) {
      if (!(VERBS as readonly string[]).includes(method)) continue;
      out.push({ method: method as Verb, pattern, regex: compile(pattern) });
    }
  }
  return out;
}

export function routeProblem(routes: readonly FixtureRoute[], method: string, requestPath: string): string | null {
  const samePath = routes.filter((route) => route.regex.test(requestPath));
  if (samePath.length === 0) return `${method} ${requestPath} is not in the route export`;
  if (!samePath.some((route) => route.method === method)) return `${method} ${requestPath} uses a method the route export does not list`;
  return null;
}

/** A fake server that answers only the fixture. Anything else is a 404 the contract test records. */
export function strictServer(routes: readonly FixtureRoute[]): FakeServer {
  const server = createFakeServer();
  server.enforceMinVersion = false;
  const seen = new Set<string>();
  for (const route of routes) {
    const key = `${route.method} ${route.pattern}`;
    if (seen.has(key)) continue;
    seen.add(key);
    server.route(route.method, route.pattern, { data: {}, meta: {} }, { auth: false });
  }
  return server;
}

export function useStrictServer(server: FakeServer): void {
  resetApiConfig();
  configureApi({
    baseUrl: 'https://example.test/api/v1',
    appVersion: '3.0.0',
    buildNumber: '1',
    platform: 'ios',
    fetch: server.fetch,
    getToken: () => 'fixture-token',
    random: () => 0,
  });
}

/** wave-C.md section 15. The feature folder decides which app task owns a mismatch. */
export function ownerOf(spec: string): string {
  if (spec.startsWith('hk/minibar')) return 'C-APP-HK-02';
  if (spec.startsWith('hk/admin')) return 'C-APP-HK-03';
  if (spec.startsWith('hk/')) return 'C-APP-HK-01';
  if (spec.startsWith('audit/runner')) return 'C-APP-AUD-02';
  if (spec.startsWith('audit/work')) return 'C-APP-AUD-03';
  if (spec.startsWith('audit/templates')) return 'C-APP-AUD-04';
  if (spec.startsWith('audit/insights')) return 'C-APP-AUD-05';
  if (spec.startsWith('audit/manage')) return 'C-APP-AUD-06';
  if (spec.startsWith('audit/')) return 'C-APP-AUD-01';
  if (spec.startsWith('fsms/admin')) return 'C-APP-FSMS-02';
  if (spec.startsWith('fsms/')) return 'C-APP-FSMS-01';
  if (spec.startsWith('attendance/review')) return 'C-APP-ATT-02';
  if (spec.startsWith('attendance/')) return 'C-APP-ATT-01';
  if (spec.startsWith('transport/')) return 'C-APP-TRN-01';
  if (spec.startsWith('accommodation/')) return 'C-APP-ACC-01';
  if (spec.startsWith('my_room/')) return 'C-APP-ROOM-01';
  if (spec.startsWith('city_ledger/')) return 'C-APP-CL-01';
  if (spec.startsWith('service_charge/')) return 'C-APP-SC-01';
  if (spec.startsWith('ta_mentions/')) return 'C-APP-TA-01';
  return 'C-INT-01';
}

/** True when Jest is running this file itself, not a test that imports it. */
function runsAsOwnTest(file: string): boolean {
  const running = (typeof expect !== 'undefined' ? expect.getState().testPath : '') ?? '';
  return running.replace(/\\/g, '/').endsWith(`/${file}`);
}

if (runsAsOwnTest('kit.ts')) {
  describe('wave-c fixture matcher', () => {
    const routes = loadFixture();

    it('matches a copied accommodation route and rejects a path the export does not list', () => {
      expect(routes.length).toBeGreaterThan(50);
      expect(routeProblem(routes, 'GET', '/accommodation/assignable-users')).toBeNull();
      expect(routeProblem(routes, 'GET', '/no/such')).toMatch(/not in the route export/);
    });

    // Runs only when the portal clone is next to this repo: a later backend change must not leave the copy stale.
    (fs.existsSync(PORTAL_ROUTE_EXPORT) ? it : it.skip)('routes.fixture.json still equals the portal route export', () => {
      const exported: unknown = JSON.parse(fs.readFileSync(PORTAL_ROUTE_EXPORT, 'utf8'));
      const copied: unknown = JSON.parse(fs.readFileSync(FIXTURE_FILE, 'utf8'));
      expect(copied).toEqual(exported);
    });
  });
}
