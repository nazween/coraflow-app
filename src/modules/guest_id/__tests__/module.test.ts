import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Guest ID manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'guest_id',
      title: 'Guest ID',
      group: 'admin',
      entry: '/m/guest_id',
      menuCap: 'guest_id.menu',
      persist: false,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('guest_id')).toBeDefined();
  });

  it('is never written to disk', () => {
    expect(registry.noPersistModules()).toEqual(['guest_id']);
  });

  it('is in the launcher only for a person who holds guest_id.menu', () => {
    expect(registry.visibleModules(['guest_id.menu']).map((m) => m.id)).toEqual(['guest_id']);
    expect(registry.visibleModules(['guest_id.access'])).toEqual([]);
    expect(registry.visibleModules([])).toEqual([]);
  });

  it("opens the entry screen from the website's two Guest ID pages", () => {
    expect(registry.resolveWebUrl('/guestid')).toBe('/m/guest_id');
    expect(registry.resolveWebUrl('/guestid/device')).toBe('/m/guest_id');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/guestid?date=2026-11-23')).toBe('/m/guest_id');
    // The Admin list belongs to the other module.
    expect(registry.resolveWebUrl('/admin/guestid/devices')).toBeNull();
  });

  it('answers a notice about a device with the state of the phone, and nothing else', () => {
    const notice = { module: 'guest_id', entity: 'device', id: 7, action: 'approved', version: 12 };
    expect(manifest.onNotice?.(notice)).toEqual([['guest_id', 'device']]);
    expect(registry.noticeKeys(notice)).toEqual([['guest_id', 'device']]);
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('guest_id_devices')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((m) => m.id).sort()).toEqual(['guest_id', 'guest_id_devices']);
  });
});
