/**
 * D-APP-50, acceptance 2 (ManifestsTest): the eleven Wave D manifests load through the generated index, have unique ids, entry
 * /m/<id> and menuCap <id>.menu; only seven of them have a launcher tile; six never write to the disk.
 *
 * Also pinned here: the capability keys the screens ask for are keys the server's capability classes can grant (wave-D.md
 * section 5), and the outbox kinds are the two the plan names.
 */
import fs from 'node:fs';

import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { modules as generated } from '@/modules/index.gen';

import {
  ALL_WAVE_D_CAPS,
  NO_PERSIST_IDS,
  TILE_IDS,
  WAVE_D_IDS,
  WAVE_D_MANIFESTS,
  moduleSourceFiles,
  routeFileExists,
} from './kit';

const registry = createRegistry(WAVE_D_MANIFESTS, { strict: true });

describe('the generated index', () => {
  it('contains the eleven Wave D manifests, once each', () => {
    const ids = (generated as readonly ModuleManifest[]).map((manifest) => manifest.id);
    for (const id of WAVE_D_IDS) expect({ id, found: ids.filter((found) => found === id).length }).toEqual({ id, found: 1 });
  });

  it('holds the very manifests the module files export', () => {
    const byId = new Map((generated as readonly ModuleManifest[]).map((manifest) => [manifest.id, manifest]));
    for (const manifest of WAVE_D_MANIFESTS) expect(byId.get(manifest.id)).toBe(manifest);
  });
});

describe('createRegistry with the eleven manifests', () => {
  it('accepts them in strict mode: unique ids, entry /m/<id>, menuCap <id>.menu', () => {
    expect(registry.issues).toEqual([]);
    expect(registry.modules.map((manifest) => manifest.id).sort()).toEqual([...WAVE_D_IDS].sort());
    expect(new Set(WAVE_D_MANIFESTS.map((manifest) => manifest.id)).size).toBe(WAVE_D_MANIFESTS.length);
    for (const manifest of WAVE_D_MANIFESTS) {
      expect({ id: manifest.id, entry: manifest.entry, menuCap: manifest.menuCap }).toEqual({
        id: manifest.id,
        entry: `/m/${manifest.id}`,
        menuCap: `${manifest.id}.menu`,
      });
    }
  });

  it('gives every entry a route file, so a tile or a link can open it', () => {
    for (const manifest of WAVE_D_MANIFESTS) expect({ entry: manifest.entry, file: routeFileExists(manifest.entry) }).toEqual({ entry: manifest.entry, file: true });
  });

  it('gives each module the launcher group wave-D.md section 5 names', () => {
    const groups = Object.fromEntries(WAVE_D_MANIFESTS.map((manifest) => [manifest.id, manifest.group]));
    expect(groups).toEqual({
      employee: 'people',
      department: 'people',
      career: 'people',
      survey: 'people',
      league: 'everyday',
      feed_settings: 'admin',
      guest_id: 'admin',
      guest_id_devices: 'admin',
      settings: 'admin',
      signin_admin: 'admin',
      activity_log: 'admin',
    });
  });
});

describe('who gets a launcher tile', () => {
  it('shows only employee, career, survey, league, guest_id, guest_id_devices and settings to a person who holds every Wave D capability', () => {
    const visible = registry.visibleModules(ALL_WAVE_D_CAPS).map((manifest) => manifest.id);
    expect([...visible].sort()).toEqual([...TILE_IDS].sort());
  });

  it('draws the seven tiles in launcher order: group, then the order number of the manifest', () => {
    expect(registry.visibleModules(ALL_WAVE_D_CAPS).map((manifest) => manifest.id)).toEqual([
      'league',
      'employee',
      'career',
      'survey',
      'guest_id',
      'guest_id_devices',
      'settings',
    ]);
    expect(registry.visibleGroups(ALL_WAVE_D_CAPS).map((entry) => [entry.group, entry.modules.map((manifest) => manifest.id)])).toEqual([
      ['everyday', ['league']],
      ['people', ['employee', 'career', 'survey']],
      ['admin', ['guest_id', 'guest_id_devices', 'settings']],
    ]);
  });

  it('has no tile for department, feed_settings, signin_admin and activity_log: the server never grants their menu key', () => {
    for (const id of ['department', 'feed_settings', 'signin_admin', 'activity_log']) {
      expect(ALL_WAVE_D_CAPS).not.toContain(`${id}.menu`);
      expect(registry.visibleModules(ALL_WAVE_D_CAPS).map((manifest) => manifest.id)).not.toContain(id);
    }
  });

  it('shows a tile for the menu key alone, and for nothing else: access without the menu key hides it', () => {
    for (const id of TILE_IDS) {
      expect(registry.visibleModules([`${id}.menu`]).map((manifest) => manifest.id)).toEqual([id]);
      expect(registry.visibleModules([`${id}.access`])).toEqual([]);
    }
  });
});

describe('what is never written to the disk', () => {
  it('sets persist: false on employee, survey, guest_id, guest_id_devices, signin_admin and activity_log', () => {
    for (const id of NO_PERSIST_IDS) expect({ id, persist: registry.get(id)?.persist }).toEqual({ id, persist: false });
  });

  it('lists exactly those six as the registry hands them to the persister', () => {
    expect(registry.noPersistModules()).toEqual([...NO_PERSIST_IDS].sort());
  });

  it('leaves department, career, league, feed_settings and settings to the query-level rule (meta.persist) or to the cache', () => {
    for (const id of WAVE_D_IDS.filter((other) => !(NO_PERSIST_IDS as readonly string[]).includes(other))) {
      expect({ id, persist: registry.get(id)?.persist }).toEqual({ id, persist: undefined });
    }
  });
});

describe('the outbox kinds', () => {
  it('registers employee.status and career.applicant_status, and nothing else in this wave', () => {
    expect(registry.outboxHandler('employee', 'employee.status')).toEqual(expect.any(Object));
    expect(registry.outboxHandler('career', 'career.applicant_status')).toEqual(expect.any(Object));
    for (const manifest of WAVE_D_MANIFESTS) {
      const kinds = Object.keys(manifest.outbox ?? {});
      const expected = manifest.id === 'employee' ? ['employee.status'] : manifest.id === 'career' ? ['career.applicant_status'] : [];
      expect({ id: manifest.id, kinds }).toEqual({ id: manifest.id, kinds: expected });
    }
  });
});

describe('the capability keys the screens ask for', () => {
  /** Every `useCan('x.y')` and `can('x.y')` in the sources of the eleven modules, with the file it is in. */
  function askedKeys(): { key: string; file: string }[] {
    const found: { key: string; file: string }[] = [];
    for (const id of WAVE_D_IDS) {
      for (const file of moduleSourceFiles(id)) {
        const text = fs.readFileSync(file, 'utf8');
        for (const match of text.matchAll(/\b(?:useCan|can)\(\s*['"]([a-z_]+\.[a-z_]+)['"]/g)) found.push({ key: match[1], file });
      }
    }
    return found;
  }

  it('finds the keys of the screens (the scan reads real sources)', () => {
    const keys = new Set(askedKeys().map((entry) => entry.key));
    for (const key of ['employee.hr', 'career.manage', 'survey.manage', 'league.edit', 'settings.access', 'activity_log.trail']) expect(keys.has(key)).toBe(true);
  });

  it('asks only for keys that a server capability class can grant', () => {
    const unknown = askedKeys().filter((entry) => (WAVE_D_IDS as readonly string[]).includes(entry.key.split('.')[0]) && !ALL_WAVE_D_CAPS.includes(entry.key));
    expect(unknown.map((entry) => `${entry.key} in ${entry.file}`)).toEqual([]);
  });

  it('keeps every key of the list in the namespace of one of the eleven modules', () => {
    for (const key of ALL_WAVE_D_CAPS) expect(WAVE_D_IDS as readonly string[]).toContain(key.split('.')[0]);
  });
});
