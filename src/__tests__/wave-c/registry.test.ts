/**
 * C-INT-01 acceptance 1. The ten Wave C manifests load through the generated index,
 * once each, with an entry route that exists, menuCap "<id>.menu", the persist
 * values wave-C.md section 3 names, and the outbox kinds those module sections name.
 */
import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { modules as generated } from '@/modules/index.gen';

import { MANIFESTS, routeFileExists } from './kit';

/**
 * Launcher groups. wave-C.md section 3 names persist, not the launcher group, so these are the
 * groups each module file declares (everyday, operations, or people).
 */
const GROUPS: Record<string, string> = {
  hk: 'operations',
  audit: 'operations',
  fsms: 'operations',
  attendance: 'everyday',
  transport: 'operations',
  accommodation: 'people',
  my_room: 'everyday',
  city_ledger: 'everyday',
  service_charge: 'everyday',
  ta_mentions: 'operations',
};

/** wave-C.md section 3 names these six. The other four are not named there; the module file's value is locked below. */
const PERSIST: Record<string, boolean> = {
  hk: true,
  audit: true,
  fsms: true,
  attendance: false,
  accommodation: false,
  city_ledger: false,
  transport: true,
  my_room: true,
  service_charge: true,
  ta_mentions: true,
};

/**
 * Kinds named in wave-C.md (hk seven kinds, fsms entry.save, attendance sheet.save,
 * transport trip.create and refuel.create, audit answers.save / photo.upload / inspection.complete).
 * Modules the plan calls online-only have no outbox.
 */
const OUTBOX: Record<string, readonly string[]> = {
  hk: ['visit.in', 'visit.out', 'visit.autosave', 'visit.save', 'note.add', 'minibar.save', 'minibar.second'],
  audit: ['answers.save', 'photo.upload', 'inspection.complete'],
  fsms: ['entry.save'],
  attendance: ['sheet.save'],
  transport: ['trip.create', 'refuel.create'],
  accommodation: [],
  my_room: [],
  city_ledger: [],
  service_charge: [],
  ta_mentions: [],
};

describe('Wave C registry', () => {
  it('loads the ten manifests through the generated index, once each', () => {
    const ids = (generated as readonly ModuleManifest[]).map((manifest) => manifest.id);
    for (const manifest of MANIFESTS) {
      expect(ids.filter((found) => found === manifest.id)).toHaveLength(1);
    }
    const byId = new Map((generated as readonly ModuleManifest[]).map((manifest) => [manifest.id, manifest]));
    for (const manifest of MANIFESTS) expect(byId.get(manifest.id)).toBe(manifest);
  });

  it('accepts them in strict mode, with menuCap and an entry file', () => {
    const registry = createRegistry(MANIFESTS, { strict: true });
    expect(registry.issues).toEqual([]);
    expect(registry.modules.map((manifest) => manifest.id).sort()).toEqual(MANIFESTS.map((manifest) => manifest.id).sort());
    for (const manifest of registry.modules) {
      expect(manifest.menuCap).toBe(`${manifest.id}.menu`);
      expect(manifest.entry.startsWith(`/m/${manifest.id}`)).toBe(true);
      expect(routeFileExists(manifest.entry)).toBe(true);
    }
  });

  it('uses the group each module declares and the persist values wave-C.md section 3 names', () => {
    for (const manifest of MANIFESTS) {
      expect(manifest.group).toBe(GROUPS[manifest.id]);
      expect(manifest.persist).toBe(PERSIST[manifest.id]);
    }
  });

  it('declares exactly the outbox kinds the plan names', () => {
    for (const manifest of MANIFESTS) {
      const kinds = Object.keys(manifest.outbox ?? {}).sort();
      expect(kinds).toEqual([...OUTBOX[manifest.id]].sort());
    }
  });
});
