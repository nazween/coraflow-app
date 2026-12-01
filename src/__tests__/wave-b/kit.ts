/**
 * Small pure helpers of the Wave B tests (no React, no rendering): the route files of src/app, the plan's route list, and the
 * capability keys a screen needs. Like `fakeWaveB.ts`, this file is run by Jest as a test when Jest is asked to run it, so it ends
 * with a short self-test that is registered only then.
 */
import fs from 'node:fs';
import path from 'node:path';

import { RETIRED_MODULES, moduleOfRoute } from '@/lib/links';

import { runsAsOwnTest } from './fakeWaveB';

export const ROOT = path.resolve(__dirname, '..', '..', '..');
export const APP_DIR = path.join(ROOT, 'src', 'app');
export const PLAN_FILE = path.join(ROOT, 'docs', 'plans', 'wave-B.md');

/** The eight Wave B modules the app has. The ninth, the Noticeboard (`notice`), was removed by the owner on 2026-11-28 (X-APP-09). */
export const WAVE_B_IDS = ['exit_pass', 'gate_pass', 'trip', 'event', 'activity', 'task', 'buggy', 'calendar'] as const;
export type WaveBId = (typeof WAVE_B_IDS)[number];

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
 * True when an app route (`/m/task/42`, `/m/event/:id/teams`, `/m/trip/manage?tab=history`) is a file of src/app/m: a static name
 * first, then a `[param]` entry, down to an `index.tsx` or a named file. The query and a trailing slash are ignored.
 */
export function routeFileExists(route: string): boolean {
  const clean = route.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!clean.startsWith('/m/')) return false;
  const segments = clean.split('/').filter(Boolean).slice(1);
  return exists(path.join(APP_DIR, 'm'), segments);
}

/** The text of section 3 ("Modules") of wave-B.md, up to section 4. */
export function planSectionThree(): string {
  const text = fs.readFileSync(PLAN_FILE, 'utf8');
  const start = text.indexOf('\n## 3. Modules');
  const end = text.indexOf('\n## 4. ');
  if (start < 0 || end < start) throw new Error('wave-B.md: section 3 was not found');
  return text.slice(start, end);
}

/**
 * Every app route (a backticked `/m/...` text) that section 3 names, without its query, sorted. The routes of a retired module
 * (the removed Noticeboard) are left out: the plan is a history and still names them, the app no longer has them.
 */
export function planRoutes(): string[] {
  const found = new Set<string>();
  for (const match of planSectionThree().matchAll(/`(\/m\/[^`\s]+)`/g)) {
    const route = match[1].split(/[?#]/)[0].replace(/\/+$/, '');
    const module = moduleOfRoute(route);
    if (module === null || !RETIRED_MODULES.includes(module)) found.add(route);
  }
  return [...found].sort();
}

if (runsAsOwnTest('kit.ts')) {
  describe('the route helpers of the Wave B tests', () => {
    it('finds static and [param] route files and refuses a route that has no file', () => {
      expect(routeFileExists('/m/task')).toBe(true);
      expect(routeFileExists('/m/task/42')).toBe(true);
      expect(routeFileExists('/m/event/:id/teams')).toBe(true);
      expect(routeFileExists('/m/trip/manage?tab=history')).toBe(true);
      expect(routeFileExists('/m/task/42/nothing')).toBe(false);
      expect(routeFileExists('/m/nothing')).toBe(false);
      expect(routeFileExists('/tasks')).toBe(false);
    });

    it('reads the route list of the plan', () => {
      expect(planRoutes()).toEqual(expect.arrayContaining(['/m/exit_pass/pending', '/m/trip/[id]/roll-call']));
    });
  });
}
