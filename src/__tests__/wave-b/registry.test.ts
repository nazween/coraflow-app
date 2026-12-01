/**
 * B-APP-30, acceptance 1: the registry holds the eight Wave B manifests, `createRegistry` accepts them, and every route wave-B.md
 * section 3 names for the app exists as a file under src/app/m/. (The ninth module of the plan, the Noticeboard, was removed by the
 * owner in X-APP-09: its routes are left out of the check, see `planRoutes` in kit.ts.)
 */
import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { modules as generated } from '@/modules/index.gen';
import activity from '@/modules/activity/module';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import gatePass from '@/modules/gate_pass/module';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';

import { WAVE_B_IDS, planRoutes, routeFileExists } from './kit';

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];

describe('the generated index', () => {
  it('contains the eight Wave B manifests, once each', () => {
    const ids = (generated as readonly ModuleManifest[]).map((manifest) => manifest.id);
    for (const id of WAVE_B_IDS) expect(ids.filter((found) => found === id)).toHaveLength(1);
  });

  it('holds the very manifests the module files export', () => {
    const byId = new Map((generated as readonly ModuleManifest[]).map((manifest) => [manifest.id, manifest]));
    for (const manifest of MANIFESTS) expect(byId.get(manifest.id)).toBe(manifest);
  });
});

describe('createRegistry with the eight manifests', () => {
  it('accepts them in strict mode: unique ids, the entry under /m/<id>, menuCap <id>.menu', () => {
    const registry = createRegistry(MANIFESTS, { strict: true });
    expect(registry.issues).toEqual([]);
    expect(registry.modules.map((manifest) => manifest.id).sort()).toEqual([...WAVE_B_IDS].sort());
    for (const manifest of registry.modules) {
      expect(manifest.entry === `/m/${manifest.id}` || manifest.entry.startsWith(`/m/${manifest.id}/`)).toBe(true);
      expect(manifest.menuCap).toBe(`${manifest.id}.menu`);
    }
    expect(new Set(MANIFESTS.map((manifest) => manifest.id)).size).toBe(MANIFESTS.length);
  });

  it('shows the launcher fields wave-B.md section 3 gives each module (group, order, icon, entry)', () => {
    const plan: Record<string, { group: string; order: number; icon: string }> = {
      exit_pass: { group: 'everyday', order: 20, icon: 'exit' },
      gate_pass: { group: 'everyday', order: 30, icon: 'gate' },
      buggy: { group: 'everyday', order: 40, icon: 'buggy' },
      trip: { group: 'everyday', order: 50, icon: 'map' },
      event: { group: 'everyday', order: 60, icon: 'ticket' },
      activity: { group: 'everyday', order: 70, icon: 'sparkle' },
      calendar: { group: 'everyday', order: 80, icon: 'cal' },
      task: { group: 'operations', order: 60, icon: 'tasks' },
    };
    for (const manifest of MANIFESTS) {
      expect({ group: manifest.group, order: manifest.order, icon: manifest.icon }).toEqual(plan[manifest.id]);
      expect(manifest.entry).toBe(`/m/${manifest.id}`);
    }
  });

  it('declares exactly the four Inbox sections of wave-B.md section 4, with their capability and their key in InboxCounts', () => {
    const registry = createRegistry(MANIFESTS, { strict: true });
    const withInbox = registry.modules.filter((manifest) => manifest.inbox).map((manifest) => manifest.id).sort();
    expect(withInbox).toEqual(['buggy', 'exit_pass', 'gate_pass', 'task']);

    const counts = { counts: { 'exit_pass.pending': 3, 'gate_pass.pending': 1, 'task.open': 2, 'buggy.pending': 4 }, badge: 10, rows: [] };
    const sections = registry.inboxSections(['exit_pass.approve', 'gate_pass.approve', 'task.access', 'buggy.manage']);
    expect(sections.map((section) => [section.module, section.title, section.cap, section.count(counts)])).toEqual([
      ['exit_pass', 'Exit passes', 'exit_pass.approve', 3],
      ['gate_pass', 'Gate passes', 'gate_pass.approve', 1],
      ['buggy', 'Buggy requests', 'buggy.manage', 4],
      ['task', 'Tasks', 'task.access', 2],
    ]);
  });

  it('declares no quickAction and no tab: Home names its own tiles and the shell owns the tabs (wave-B.md section 4)', () => {
    for (const manifest of MANIFESTS) {
      expect(manifest.quickAction).toBeUndefined();
      expect(manifest.tab).toBeUndefined();
    }
  });

  it('registers an outbox handler for every write kind the plan names, and never an empty handler map by mistake', () => {
    const kinds: Record<string, string[]> = {
      exit_pass: ['create', 'update', 'delete', 'on_behalf', 'approve', 'reject', 'security_approve', 'security_reject'],
      gate_pass: ['create', 'approve', 'reject'],
      trip: ['join', 'leave', 'create', 'update', 'delete', 'roll_call', 'departed', 'returned'],
      event: ['join', 'leave', 'team_join', 'create', 'update', 'delete', 'capacity'],
      activity: ['create', 'update', 'delete', 'move', 'attendance_add', 'attendance_remove'],
      task: ['create', 'update', 'status', 'delete', 'comment_add', 'comment_remove'],
      buggy: ['create', 'cancel', 'update'],
      calendar: ['create', 'update', 'delete'],
    };
    const registry = createRegistry(MANIFESTS, { strict: true });
    for (const [id, expected] of Object.entries(kinds)) {
      for (const kind of expected) expect({ id, kind, handler: registry.outboxHandler(id, kind) }).toEqual({ id, kind, handler: expect.any(Object) });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------
// The routes named in wave-B.md section 3
// ---------------------------------------------------------------------------------------------------------

describe('the routes of wave-B.md section 3', () => {
  const routes = planRoutes();

  it('names a real list of routes (the parse found the tables)', () => {
    expect(routes.length).toBeGreaterThanOrEqual(40);
    for (const id of WAVE_B_IDS) expect(routes.some((route) => route === `/m/${id}` || route.startsWith(`/m/${id}/`))).toBe(true);
  });

  it.each(routes)('%s exists as a route file under src/app/m/', (route) => {
    expect(routeFileExists(route)).toBe(true);
  });

  it('has a route folder for each of the eight modules', () => {
    for (const id of WAVE_B_IDS) expect(routeFileExists(`/m/${id}`)).toBe(true);
  });
});
