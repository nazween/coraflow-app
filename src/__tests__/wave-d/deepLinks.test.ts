/**
 * D-APP-50, acceptance 6 (DeepLinkTest): each web path in the "Links" lines of wave-D.md section 5 resolves to its app route
 * through the registry, the route is a file, and the link router lets the right people through. /survey/<token>, the anonymous
 * answer page, resolves to nothing.
 *
 * The pairs are read from the plan itself (the lines that hold "**Links:**" and the "**Push deep links**" lines of section 5), so a
 * link the plan adds or changes is tested without a change here, and a link a module adds without the plan is caught below.
 */
import fs from 'node:fs';

import { PORTAL_HOSTS, resolveLink } from '@/lib/links';
import { createCaps, createRegistry, type ModuleManifest } from '@/lib/modules';
import { modules as generated } from '@/modules/index.gen';

import { ALL_WAVE_D_CAPS, PLAN_FILE, WAVE_D_MANIFESTS, routeFileExists, waveDCapList } from './kit';

const registry = createRegistry(WAVE_D_MANIFESTS, { strict: true });
const installed = createRegistry(generated as readonly ModuleManifest[], { strict: false, warn: () => undefined });

// ---------------------------------------------------------------------------------------------------------
// The plan's link lines
// ---------------------------------------------------------------------------------------------------------

interface Pair {
  web: string;
  app: string;
}

/** Section 5 of wave-D.md ("Modules"), up to section 6. */
function sectionFive(): string {
  const text = fs.readFileSync(PLAN_FILE, 'utf8');
  const start = text.indexOf('\n## 5. Modules');
  const end = text.indexOf('\n## 6. ');
  if (start < 0 || end < start) throw new Error('wave-D.md: section 5 was not found');
  return text.slice(start, end);
}

/**
 * Reads `` `/web/path` → `/m/route` `` pairs from the text of a link line. Several web paths may share one arrow
 * ("`/a`, `/b` → `/m/x`"); a web path with no arrow after it is "never mapped"; a `→` whose left side is not a web path (a push
 * type) is skipped.
 */
function readLine(tail: string): { pairs: Pair[]; unmapped: string[] } {
  const pairs: Pair[] = [];
  let webs: string[] = [];
  let arrow = false;
  for (const match of tail.matchAll(/`([^`]+)`|(→)/g)) {
    if (match[2] === '→') {
      arrow = true;
      continue;
    }
    const value = match[1];
    if (value.startsWith('/m/')) {
      if (arrow) pairs.push(...webs.map((web) => ({ web, app: value })));
      webs = [];
      arrow = false;
    } else if (value.startsWith('/')) {
      webs.push(value);
    }
  }
  return { pairs, unmapped: webs };
}

/**
 * The plan wraps long paragraphs over several lines, so each paragraph is read whole: from its link mark to the next line that
 * starts a new bold item ("**Screens**", "**Outbox:**"), or to the end of the paragraph.
 */
function planLinks(): { pairs: Pair[]; unmapped: string[] } {
  const pairs: Pair[] = [];
  const unmapped: string[] = [];
  for (const paragraph of sectionFive().split(/\n\s*\n/)) {
    for (const mark of ['**Links:**', '**Push deep links**']) {
      const start = paragraph.indexOf(mark);
      if (start < 0) continue;
      const rest = paragraph.slice(start + mark.length);
      const next = rest.search(/\n\*\*/);
      const read = readLine(next < 0 ? rest : rest.slice(0, next));
      pairs.push(...read.pairs);
      unmapped.push(...read.unmapped);
    }
  }
  return { pairs, unmapped };
}

const plan = planLinks();

/** A value for a `:name` of a pattern. */
const SAMPLE: Record<string, string> = { id: '42', rest: 'anything' };
const fillWith = (pattern: string) => pattern.replace(/:([A-Za-z]+)/g, (_all, name: string) => SAMPLE[name] ?? '7');

// ---------------------------------------------------------------------------------------------------------

describe('the link lines of wave-D.md section 5', () => {
  it('are read in full: 18 web paths with their app routes, and one path that is never mapped', () => {
    expect(plan.pairs).toHaveLength(18);
    expect(plan.pairs.map((pair) => pair.web).sort()).toEqual(
      [
        '/activity/log',
        '/activity/login/logout',
        '/admin/feed-settings',
        '/admin/guestid/devices',
        '/admin/notification-settings',
        '/admin/permission-management',
        '/all/employee/list',
        '/company/settings/page',
        '/form/departments/page',
        '/guestid',
        '/hod/employee/list',
        '/hr/careers',
        '/hr/careers/:id/applicants',
        '/national-league',
        '/score-predictor',
        '/score-predictor/:rest',
        '/surveys',
        '/surveys/:id',
      ].sort(),
    );
    expect(plan.unmapped).toEqual(['/survey/<token>']);
  });
});

describe('each web path of the plan', () => {
  const allCaps = createCaps(ALL_WAVE_D_CAPS);
  const employeeCaps = createCaps(waveDCapList('employee'));
  const deps = { resolveWebUrl: registry.resolveWebUrl, can: allCaps.can };

  it.each(plan.pairs.map((pair) => [pair.web, pair.app] as const))('%s resolves to %s through the registry, and the route is a file', (web, app) => {
    const sample = fillWith(web);
    const route = fillWith(app);
    expect(registry.resolveWebUrl(sample)).toBe(route);
    // The whole build gives the same answer: no other module takes the path first.
    expect(installed.resolveWebUrl(sample)).toBe(route);
    expect(routeFileExists(route)).toBe(true);
  });

  it.each(plan.pairs.map((pair) => [pair.web, pair.app] as const))('%s opens %s from a push, a web path and a portal URL, for a person who holds the module access key', (web, app) => {
    const sample = fillWith(web);
    const route = fillWith(app);
    const host = PORTAL_HOSTS[0];
    expect(resolveLink(sample, deps)).toEqual({ route });
    expect(resolveLink(`https://${host}${sample}`, deps)).toEqual({ route });
    // Push extras off: only the web url. Push extras on: the route as well.
    expect(resolveLink({ type: 'sample', url: sample, notification_id: '9' }, deps)).toEqual({ route });
    expect(resolveLink({ type: 'sample', url: sample, route, notification_id: '9' }, deps)).toEqual({ route });
    // A query string on the web path does not change where it goes.
    expect(resolveLink(`${sample}?from=push`, deps)).toEqual({ route });
  });

  it.each(plan.pairs.map((pair) => [pair.web, pair.app] as const))('%s lands in the inbox for a person who may not open the module (an Employee), except National League', (web, app) => {
    const sample = fillWith(web);
    const route = fillWith(app);
    const result = resolveLink({ url: sample, notification_id: '9' }, { resolveWebUrl: registry.resolveWebUrl, can: employeeCaps.can });
    expect(result).toEqual(route.startsWith('/m/league') ? { route } : { fallback: 'inbox', notificationId: '9' });
  });
});

describe('/survey/<token>, the anonymous answer page', () => {
  const deps = { resolveWebUrl: registry.resolveWebUrl, can: createCaps(ALL_WAVE_D_CAPS).can };
  const paths = ['/survey/abc123', '/survey/abc123?lang=dv', '/survey/a-b_c.d', `https://${PORTAL_HOSTS[0]}/survey/abc123`];

  it.each(paths.map((path) => [path] as const))('%s resolves to nothing in the Wave D registry and in the whole build', (path) => {
    expect(registry.resolveWebUrl(path)).toBeNull();
    expect(installed.resolveWebUrl(path)).toBeNull();
  });

  it.each(paths.map((path) => [path] as const))('%s lands in the inbox for a person who may open the survey screens, never on one of them', (path) => {
    expect(resolveLink(path, deps)).toEqual({ fallback: 'inbox' });
    expect(resolveLink({ url: path, notification_id: '5' }, deps)).toEqual({ fallback: 'inbox', notificationId: '5' });
  });

  it('is not caught by the HR page /surveys/:id, which is a different path', () => {
    expect(registry.resolveWebUrl('/surveys/42')).toBe('/m/survey/42');
    expect(registry.resolveWebUrl('/survey')).toBeNull();
  });
});

describe('the links the manifests declare', () => {
  /** Web paths a manifest maps that the plan's link lines do not list: each is a decision of the owning task. */
  const EXTRA = new Map<string, string>([['/guestid/device', 'D-APP-09: the website device page opens the Guest ID entry screen']]);

  it('hold nothing the plan does not list, except the one extra path named here, and never a path of the public survey form', () => {
    const planned = new Set(plan.pairs.map((pair) => pair.web));
    const declared = WAVE_D_MANIFESTS.flatMap((manifest) => (manifest.links ?? []).map((link) => link.web));
    expect(declared.filter((web) => !planned.has(web) && !EXTRA.has(web))).toEqual([]);
    expect(declared.some((web) => /^\/survey\//.test(web))).toBe(false);
    for (const web of planned) expect(declared).toContain(web);
  });

  it('send the extra path to the Guest ID entry screen', () => {
    expect(registry.resolveWebUrl('/guestid/device')).toBe('/m/guest_id');
  });
});
