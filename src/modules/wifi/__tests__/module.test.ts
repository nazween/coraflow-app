import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';
import { wifiNoticeKeys } from '../keys';

const registry = createRegistry([manifest], { strict: true });

describe('the WiFi manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'wifi',
      title: 'WiFi access',
      group: 'everyday',
      entry: '/m/wifi',
      menuCap: 'wifi.menu',
      keywords: ['wifi', 'internet', 'code', 'freedom'],
      persist: false,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('wifi')).toBeDefined();
  });

  it('is a launcher tile for a person who holds wifi.menu, and only for them', () => {
    expect(registry.visibleModules(['wifi.access', 'wifi.menu']).map((module) => module.id)).toEqual(['wifi']);
    expect(registry.visibleModules(['wifi.access'])).toEqual([]);
    expect(registry.visibleModules([])).toEqual([]);
  });

  it('is found by the words people type into the launcher search', () => {
    for (const word of ['wifi', 'internet', 'code', 'freedom']) {
      expect(manifest.keywords).toContain(word);
    }
  });

  it("maps the website's /wifi page to the screen", () => {
    expect(registry.resolveWebUrl('/wifi')).toBe('/m/wifi');
    expect(registry.resolveWebUrl('/wifi/')).toBe('/m/wifi');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/wifi')).toBe('/m/wifi');
    expect(registry.resolveWebUrl('/wifi/access/admin')).toBeNull();
  });

  it("answers a WiFi notice with the person's state, the approver's list, the Inbox counts and the Home summary", () => {
    const notice = { module: 'wifi', entity: 'code', id: 12, action: 'updated', version: 5 };
    const wanted = [
      ['wifi', 'detail'],
      ['wifi', 'requests'],
      ['notification', 'counts'],
      ['home', 'summary'],
    ];

    expect(manifest.onNotice?.(notice)).toEqual(wanted);
    expect(registry.noticeKeys(notice)).toEqual(wanted);
    expect(wifiNoticeKeys()).toEqual(wanted);
  });

  it('keeps every query of the module off the disk', () => {
    expect(registry.noPersistModules()).toEqual(['wifi']);
  });

  it('declares no tab, inbox section or quick action of its own', () => {
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
    expect(manifest.quickAction).toBeUndefined();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('freedom_menu')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((module) => module.id).sort()).toEqual(['freedom_menu', 'wifi']);
  });
});
