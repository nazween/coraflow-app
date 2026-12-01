/**
 * B-APP-30, acceptance 3: deep links into the eight Wave B modules.
 *
 *  - every web path in each manifest's `links` resolves to an app route that is a file of src/app/m;
 *  - every push data sample of the server's `<Module>Routes` classes ({type, url, ...id}) resolves to an existing app route, with the
 *    server's push extras on (`route` in the data) and off (the web `url` through the manifests' `links`);
 *  - a push for an id the person may not open lands on the module's not-found state, not on a crash.
 */
import fs from 'node:fs';
import path from 'node:path';

import { configure, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { openLinkInput } from '@/features/shell/wiring';
import { resolveLink } from '@/lib/links';
import { createCaps, createRegistry, type ModuleManifest } from '@/lib/modules';
import activity from '@/modules/activity/module';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import gatePass from '@/modules/gate_pass/module';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';
import { renderApp } from '@/testing';

import { SEED, createWaveBServer, personaMe, waveBCaps, type Persona } from './fakeWaveB';
import { routeFileExists } from './kit';

configure({ asyncUtilTimeout: 8000 });

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];
const registry = createRegistry(MANIFESTS, { strict: true });
const ACCESS = createCaps(Object.values(MANIFESTS).map((manifest) => `${manifest.id}.access`));

const deps = { resolveWebUrl: registry.resolveWebUrl, can: ACCESS.can };

// ---------------------------------------------------------------------------------------------------------
// The web paths of the manifests
// ---------------------------------------------------------------------------------------------------------

const LINKS = MANIFESTS.flatMap((manifest) => (manifest.links ?? []).map((link) => ({ id: manifest.id, web: link.web, app: link.app })));

/** A web pattern with a made-up value for each `:param`. */
const sample = (pattern: string) => pattern.replace(/:([A-Za-z]+)/g, '42');

describe('the web paths of each manifest', () => {
  it('every manifest of Wave B that has a web page declares at least one link', () => {
    const withLinks = new Set(LINKS.map((link) => link.id));
    for (const id of ['exit_pass', 'gate_pass', 'trip', 'event', 'activity', 'task', 'buggy', 'calendar']) expect(withLinks.has(id)).toBe(true);
  });

  it.each(LINKS.map((link) => [link.id, link.web] as const))('%s: %s resolves to an app route that is a file', (id, web) => {
    const route = registry.resolveWebUrl(sample(web));
    expect(route).not.toBeNull();
    expect(route as string).toMatch(new RegExp(`^/m/${id}(/|\\?|$)`));
    expect(routeFileExists(route as string)).toBe(true);
    // And through the router, with the capability of the module: a route to open, not the inbox.
    expect(resolveLink(sample(web), deps)).toEqual({ route });
  });

  it('a path of an id that is not a number never becomes a route to another screen', () => {
    // The id routes take digits only: anything else falls back to the module list.
    expect(registry.resolveWebUrl('/tasks/abc')).toBe('/m/task');
    expect(registry.resolveWebUrl('/gatepass/show/..%2Fme')).toBeNull();
    expect(registry.resolveWebUrl('/buggy/1%2F..%2Fme')).toBeNull();
    expect(registry.resolveWebUrl('/buggy/x')).toBe('/m/buggy');
  });
});

// ---------------------------------------------------------------------------------------------------------
// The push data of the server's route classes
// ---------------------------------------------------------------------------------------------------------

interface PushSample {
  module: string;
  type: string;
  /** The web path the notification carries (`data.url`). */
  url: string;
  /** The id key the server's class reads, or null for a type without one. */
  idKey: string | null;
}

/** The samples the server's `<Module>Routes` classes document (app/Services/V1/Push/Routes/*.php; wave-B.md section 3). */
const PUSH: PushSample[] = [
  { module: 'exit_pass', type: 'exit_pass_request', url: '/exitpass', idKey: 'exit_pass_id' },
  { module: 'exit_pass', type: 'exit_pass_update', url: '/exitpass', idKey: 'exit_pass_id' },
  { module: 'gate_pass', type: 'gate_pass', url: '/gate-passes', idKey: 'gatepass_id' },
  { module: 'trip', type: 'trip_created', url: '/trips', idKey: 'trip_id' },
  { module: 'trip', type: 'trip_added', url: '/trips', idKey: 'trip_id' },
  { module: 'trip', type: 'trip_reminder', url: '/trips', idKey: 'trip_id' },
  { module: 'trip', type: 'trip_joined', url: '/trips', idKey: 'trip_id' },
  { module: 'event', type: 'event_created', url: '/events', idKey: 'event_id' },
  { module: 'event', type: 'event_reminder', url: '/events', idKey: 'event_id' },
  { module: 'task', type: 'task_assigned', url: '/tasks', idKey: 'task_id' },
  { module: 'task', type: 'task_updated', url: '/tasks', idKey: 'task_id' },
  { module: 'task', type: 'task_comment', url: '/tasks', idKey: 'task_id' },
  { module: 'buggy', type: 'buggy_request_created', url: '/buggy', idKey: 'buggy_request_id' },
  { module: 'buggy', type: 'buggy_request_assigned', url: '/buggy', idKey: 'buggy_request_id' },
  { module: 'buggy', type: 'buggy_request_updated', url: '/buggy', idKey: 'buggy_request_id' },
];

/** The route the server's class makes for a type and an id (the same rule in every class: an id above 0, else the module list). */
function serverRoute(sample: PushSample, id: number | string | null): string {
  const base = `/m/${sample.module}`;
  const whole = typeof id === 'number' ? id : typeof id === 'string' && /^\d{1,18}$/.test(id) ? Number(id) : 0;
  return whole > 0 ? `${base}/${whole}` : base;
}

describe('the push data of the server route classes', () => {
  const ids: (number | string | null)[] = [123, '45', null];

  it.each(PUSH.flatMap((entry) => ids.map((id) => [entry.type, id, entry] as const)))(
    '%s with id %s: the route in the data opens an existing app route, and so does the bare url',
    (_type, id, entry) => {
      const data: Record<string, unknown> = { type: entry.type, url: entry.url, notification_id: '9', ...(entry.idKey && id !== null ? { [entry.idKey]: String(id) } : {}) };

      // Push extras on: the server adds `route`.
      const route = serverRoute(entry, id);
      expect(routeFileExists(route)).toBe(true);
      expect(resolveLink({ ...data, route }, deps)).toEqual({ route });

      // Push extras off: only the web `url`; the manifests' `links` find the module's screen.
      const byUrl = resolveLink({ type: entry.type, url: entry.url }, deps);
      expect(byUrl).toEqual({ route: `/m/${entry.module}` });
      expect(routeFileExists(`/m/${entry.module}`)).toBe(true);
    },
  );

  it('the server also sends /tasks/:id as a web path: it opens that task', () => {
    expect(resolveLink({ type: 'task_updated', url: '/tasks/77' }, deps)).toEqual({ route: '/m/task/77' });
  });

  it('a push for a module the person has no access to opens the inbox, never the screen', () => {
    for (const entry of PUSH) {
      const none = { resolveWebUrl: registry.resolveWebUrl, can: createCaps([]).can };
      expect(resolveLink({ type: entry.type, url: entry.url, route: serverRoute(entry, 5) }, none)).toEqual({ fallback: 'inbox' });
    }
  });

  it('a push with a hostile id or route never reaches another screen', () => {
    expect(resolveLink({ type: 'task_updated', url: '/tasks', route: '/m/task/../me' }, deps)).toEqual({ route: '/m/task' });
    expect(resolveLink({ type: 'task_updated', url: '/nothing', route: 'https://example.test/m/task/1' }, deps)).toEqual({ fallback: 'inbox' });
  });

  // When the portal repository is next door, its route classes are read: the app's samples must name every type of the server's
  // classes for the eight modules, with the same id key and the same web paths.
  const PORTAL_ROUTES = path.resolve(__dirname, '..', '..', '..', '..', 'CoraFlow-portal', 'app', 'Services', 'V1', 'Push', 'Routes');
  const portal = fs.existsSync(PORTAL_ROUTES) ? it : it.skip;
  const FILES: Record<string, string> = { exit_pass: 'ExitPassRoutes', gate_pass: 'GatePassRoutes', trip: 'TripRoutes', event: 'EventRoutes', task: 'TaskRoutes', buggy: 'BuggyRoutes' };

  portal.each(Object.entries(FILES))('%s: the samples cover every type and web path of %sRoutes.php', (module, file) => {
    const source = fs.readFileSync(path.join(PORTAL_ROUTES, `${file}.php`), 'utf8');
    const byType = source.slice(source.indexOf('function byType'), source.indexOf('function byUrl'));
    const byUrl = source.slice(source.indexOf('function byUrl'));
    const types = [...byType.matchAll(/'([a-z_]+)'\s*=>/g)].map((match) => match[1]).sort();
    const idKeys = [...new Set([...byType.matchAll(/\$data\['([a-z_]+)'\]/g)].map((match) => match[1]))];
    const urls = [...byUrl.matchAll(/'(\/[^']*)'\s*=>\s*'(\/m\/[^']*)'/g)].map((match) => [match[1], match[2]]);

    const mine = PUSH.filter((entry) => entry.module === module);
    expect(mine.map((entry) => entry.type).sort()).toEqual(types);
    expect([...new Set(mine.map((entry) => entry.idKey))]).toEqual(idKeys);
    for (const [url, target] of urls) {
      const found = registry.resolveWebUrl(sample(url));
      expect(found).not.toBeNull();
      expect(routeFileExists(found as string)).toBe(true);
      // `/tasks/:id` goes to `/m/task/:id`; every other web path to the module list.
      expect(target.replace(/:id$/, '42')).toBe(found === '/m/task/42' ? '/m/task/42' : found);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------
// A push for an id the person may not open
// ---------------------------------------------------------------------------------------------------------

interface Closed {
  module: string;
  who: Persona;
  /** Why the person gets a 404 for it. */
  why: string;
  type: string;
  idKey: string;
  id: number;
  testID: string;
}

const CLOSED: Closed[] = [
  { module: 'exit_pass', who: 'employee', why: 'a pass of somebody else', type: 'exit_pass_update', idKey: 'exit_pass_id', id: SEED.pass.readyAtGate, testID: 'exit-pass-detail-missing' },
  { module: 'gate_pass', who: 'security', why: 'a pass that does not exist', type: 'gate_pass', idKey: 'gatepass_id', id: 9999, testID: 'gate-pass-detail-missing' },
  { module: 'trip', who: 'employee', why: 'a trip that was removed', type: 'trip_reminder', idKey: 'trip_id', id: 9999, testID: 'trip-detail-not-found' },
  { module: 'event', who: 'employee', why: 'an event that was removed', type: 'event_reminder', idKey: 'event_id', id: 9999, testID: 'event-detail-missing' },
  { module: 'task', who: 'security', why: 'a task of two other people', type: 'task_assigned', idKey: 'task_id', id: SEED.task.toEmployee, testID: 'task-detail-missing' },
  { module: 'buggy', who: 'hod', why: 'the request of another department', type: 'buggy_request_updated', idKey: 'buggy_request_id', id: SEED.buggy.pending, testID: 'buggy-detail-missing' },
];

describe('a push for an id the person may not open', () => {
  it.each(CLOSED.map((entry) => [entry.module, entry.why, entry] as const))(
    '%s (%s): the notification tap lands on the not-found state of the module',
    async (module, _why, entry) => {
      const { server } = createWaveBServer();
      const caps = [...waveBCaps(entry.who), `${module}.access`];
      await renderApp({ server, session: personaMe(entry.who), caps, manifests: MANIFESTS });
      expect(await screen.findByTestId('tabs-layout')).toBeTruthy();

      // What the shell does with a tap: the push data goes through openLinkInput, which resolves it with the person's capabilities.
      const outcome = openLinkInput(
        { type: entry.type, url: `/${module}`, notification_id: '7', [entry.idKey]: String(entry.id), route: `/m/${module}/${entry.id}` },
        { router },
      );
      expect(outcome).toBe('opened');

      expect(await screen.findByTestId(entry.testID)).toBeTruthy();
      // The server was asked, and said 404: not a crash and not a stale copy.
      const asked = server.requests((request) => request.path.includes(`/${entry.id}`) && request.method === 'GET');
      expect(asked.length).toBeGreaterThan(0);
      expect(asked.every((request) => request.status === 404)).toBe(true);
      expect(server.errors).toEqual([]);
    },
  );

  it('an activity that was deleted shows the same kind of state (the module has no push, but its links and routes open ids)', async () => {
    const { server } = createWaveBServer();
    await renderApp({ server, session: personaMe('employee'), manifests: MANIFESTS });
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(openLinkInput('/m/activity/9999', { router })).toBe('opened');
    expect(await screen.findByTestId('activity-detail-not-found')).toBeTruthy();
  });
});
