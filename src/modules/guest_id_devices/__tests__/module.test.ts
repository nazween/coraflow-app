import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Guest ID devices manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'guest_id_devices',
      title: 'Guest ID devices',
      group: 'admin',
      entry: '/m/guest_id_devices',
      menuCap: 'guest_id_devices.menu',
      persist: false,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('guest_id_devices')).toBeDefined();
  });

  it('is never written to disk', () => {
    expect(registry.noPersistModules()).toEqual(['guest_id_devices']);
  });

  it('is in the launcher only for a person who holds guest_id_devices.menu', () => {
    expect(registry.visibleModules(['guest_id_devices.menu']).map((m) => m.id)).toEqual(['guest_id_devices']);
    expect(registry.visibleModules(['guest_id_devices.access'])).toEqual([]);
    expect(registry.visibleModules(['guest_id.menu'])).toEqual([]);
  });

  it("opens the screen from the website's Admin page for the devices, and from no other", () => {
    expect(registry.resolveWebUrl('/admin/guestid/devices')).toBe('/m/guest_id_devices');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/admin/guestid/devices?status=pending')).toBe('/m/guest_id_devices');
    expect(registry.resolveWebUrl('/guestid')).toBeNull();
  });

  it('answers a notice about a device with the list', () => {
    const notice = { module: 'guest_id_devices', entity: 'device', id: 7, action: 'registered', version: 3 };
    expect(manifest.onNotice?.(notice)).toEqual([['guest_id_devices', 'list']]);
    expect(registry.noticeKeys(notice)).toEqual([['guest_id_devices', 'list']]);
  });

  it('does not clash with the Guest ID module, and the two do not import each other', () => {
    const both = createRegistry([manifest, fakeManifest('guest_id')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((m) => m.id).sort()).toEqual(['guest_id', 'guest_id_devices']);
  });
});
