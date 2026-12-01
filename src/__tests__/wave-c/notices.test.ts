/**
 * C-INT-01 acceptance 4. Every module and entity named in wave-C.md section 1
 * invalidates at least one key of that module, and none of another Wave C module.
 * Home, notification, inbox and feed keys are the seams of sections 2.5 and 2.6.
 */
import fs from 'node:fs';

import { fakeNotice } from '@/testing';

import { MANIFESTS, PLAN_FILE, SEAM_KEYS, WAVE_C_IDS, ownerOf } from './kit';

function entitiesFromPlan(text: string): Record<string, string[]> {
  const start = text.indexOf('So: `hk`');
  const end = text.indexOf('C-DOC-00 corrects');
  if (start < 0 || end < start) throw new Error('wave-C.md section 1 entity sentence was not found');
  const sentence = text.slice(start, end);
  const found: Record<string, string[]> = {};
  for (const match of sentence.matchAll(/`([a-z_]+)`\s*\+\s*(?:entity\s+)?([^;]+)/g)) {
    const names = [...match[2].matchAll(/`([a-z_]+)`/g)].map((part) => part[1]);
    found[match[1]] = names;
  }
  return found;
}

function rootOf(key: unknown): string {
  if (Array.isArray(key) && typeof key[0] === 'string') return key[0];
  return '';
}

describe('Wave C notice mapping', () => {
  const entities = entitiesFromPlan(fs.readFileSync(PLAN_FILE, 'utf8'));

  it('the plan names one entity list for each of the ten modules', () => {
    expect(Object.keys(entities).sort()).toEqual([...WAVE_C_IDS].sort());
    for (const names of Object.values(entities)) expect(names.length).toBeGreaterThan(0);
  });

  it('each entity invalidates its own module and no other Wave C module', () => {
    const gaps: string[] = [];
    for (const manifest of MANIFESTS) {
      const names = entities[manifest.id] ?? [];
      for (const entity of names) {
        const notice = fakeNotice(manifest.id, entity, 1, 'updated');
        const keys = manifest.onNotice?.(notice) ?? [];
        const roots = keys.map(rootOf);
        const owner = ownerOf(`${manifest.id}/`);
        if (!roots.includes(manifest.id)) gaps.push(`${manifest.id}/${entity} does not invalidate ${manifest.id} (owner ${owner})`);
        for (const root of roots) {
          if (root === manifest.id || SEAM_KEYS.has(root)) continue;
          gaps.push(`${manifest.id}/${entity} invalidates ${root} (owner ${owner})`);
        }
      }
    }
    expect(gaps).toEqual([]);
  });
});
