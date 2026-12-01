import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Freedom Menu manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'freedom_menu',
      title: 'Freedom Menu',
      group: 'everyday',
      entry: '/m/freedom_menu',
      menuCap: 'freedom_menu.menu',
      keywords: ['shop', 'prices', 'food', 'drinks'],
      persist: true,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('freedom_menu')).toBeDefined();
  });

  it('is a launcher tile for a person who holds freedom_menu.menu, and only for them', () => {
    expect(registry.visibleModules(['freedom_menu.access', 'freedom_menu.menu']).map((module) => module.id)).toEqual(['freedom_menu']);
    expect(registry.visibleModules(['freedom_menu.access'])).toEqual([]);
    expect(registry.visibleModules([])).toEqual([]);
  });

  it('is found by the words people type into the launcher search', () => {
    for (const word of ['shop', 'prices', 'food', 'drinks']) {
      expect(manifest.keywords).toContain(word);
    }
  });

  it("maps the website's /freedom-menu page to the screen", () => {
    expect(manifest.links).toHaveLength(1);
    expect(manifest.links?.[0].web).toBe('/freedom-menu');
    expect(registry.resolveWebUrl('/freedom-menu')).toBe('/m/freedom_menu');
    expect(registry.resolveWebUrl('/freedom-menu/')).toBe('/m/freedom_menu');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/freedom-menu')).toBe('/m/freedom_menu');
  });

  it('is saved on the phone, so the list reads offline', () => {
    expect(manifest.persist).toBe(true);
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('has no change notice: nothing in the portal writes the price list', () => {
    expect(manifest.onNotice).toBeUndefined();
    // The default answer to a notice is still the module's own lists, which is harmless for a module that never gets one.
    expect(registry.noticeKeys({ module: 'freedom_menu', entity: 'item', id: 1, action: 'updated', version: 1 })).toEqual([
      ['freedom_menu', 'list'],
      ['freedom_menu', 'detail', 1],
      ['freedom_menu', 'counts'],
    ]);
  });

  it('declares no tab, inbox section, quick action or outbox handler', () => {
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
    expect(manifest.quickAction).toBeUndefined();
    expect(manifest.outbox).toBeUndefined();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('wifi')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((module) => module.id).sort()).toEqual(['freedom_menu', 'wifi']);
  });
});
