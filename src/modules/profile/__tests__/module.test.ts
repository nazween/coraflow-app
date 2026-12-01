/**
 * The manifest of the Profile module (acceptance 1): the Me tab, no launcher tile, the two web links and the notice keys.
 */
import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';
import { detailKey, profileNoticeKeys } from '../keys';

describe('the manifest', () => {
  it('is the profile module with the Me tab and a menu key that is never granted', () => {
    expect(manifest.id).toBe('profile');
    expect(manifest.menuCap).toBe('profile.menu');
    expect(manifest.tab?.slot).toBe('me');
    expect(typeof manifest.tab?.component).toBe('function');
    expect(manifest.entry).toBe('/(tabs)/me');
  });

  it('passes the registry checks, owns the me slot and stays out of the launcher', () => {
    const registry = createRegistry([manifest], { strict: true });
    expect(registry.get('profile')).toBe(manifest);
    expect(registry.tabComponent('me')).toBe(manifest.tab?.component);
    // `profile.menu` is not granted by the server, so the module has no tile.
    expect(registry.visibleModules(['profile.access', 'profile.edit']).map((m) => m.id)).toEqual([]);
  });

  it('opens the app screens from the website pages', () => {
    const registry = createRegistry([manifest], { strict: true });
    expect(registry.resolveWebUrl('/profile_user')).toBe('/m/profile');
    expect(registry.resolveWebUrl('/change/password')).toBe('/m/profile/password');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/profile_user')).toBe('/m/profile');
  });

  it('maps a profile notice to the cached profile, and a me notice too', () => {
    expect(detailKey()).toEqual(['profile', 'detail']);
    expect(profileNoticeKeys()).toEqual([['profile', 'detail']]);
    for (const module of ['profile', 'me']) {
      expect(manifest.onNotice?.({ module, entity: 'profile', id: null, action: 'updated', version: 3 })).toEqual([['profile', 'detail']]);
    }
    const registry = createRegistry([manifest, fakeManifest('feed')], { strict: true });
    expect(registry.noticeKeys({ module: 'profile', entity: 'profile', id: null, action: 'updated', version: 3 })).toEqual([['profile', 'detail']]);
  });
});
