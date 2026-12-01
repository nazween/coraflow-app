import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';
import { HomeTab } from '../extras/HomeTab';
import { reorderHandler } from '../extras/quickActions';
import { HomeScreen } from '../screens/HomeScreen';

const registry = createRegistry([manifest], { strict: true });

describe('the Home manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({ id: 'home', menuCap: 'home.menu', persist: true });
    expect(registry.issues).toEqual([]);
    expect(registry.get('home')).toBeDefined();
  });

  it('fills the home tab with the Home screen and its Admin Home extras (HomeTab), by one stable component reference', () => {
    expect(manifest.tab).toEqual({ slot: 'home', component: HomeTab });
    expect(registry.tabComponent('home')).toBe(HomeTab);
    expect(registry.tabComponent('home')).toBe(registry.tabComponent('home'));
  });

  it('has no launcher tile: nobody is granted home.menu', () => {
    // Everything the server grants a person leaves the module out of the launcher.
    expect(registry.visibleModules(['home.access', 'home.quick_actions', 'home.view_as'])).toEqual([]);
    expect(registry.visibleGroups(['home.access', 'home.quick_actions', 'home.view_as'])).toEqual([]);
    // The tile would exist only for a person who held the menu key, which the server never sends.
    expect(registry.visibleModules(['home.menu']).map((module) => module.id)).toEqual(['home']);
  });

  it('maps the website\'s /home to the Home tab', () => {
    expect(registry.resolveWebUrl('/home')).toBe('/(tabs)/home');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/home')).toBe('/(tabs)/home');
    expect(registry.resolveWebUrl('/home/other')).toBeNull();
  });

  it('answers any change notice with the Home summary, whatever its profile', () => {
    const notice = { module: 'home', entity: 'quick_actions', id: null, action: 'updated', version: 3 };

    expect(manifest.onNotice?.(notice)).toEqual([['home', 'summary']]);
    expect(registry.noticeKeys(notice)).toEqual([['home', 'summary']]);
  });

  it('writes to disk (the summary is persisted for the offline screen)', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('declares no inbox section or quick action of its own, and one outbox kind: the reorder of the tiles', () => {
    expect(manifest.inbox).toBeUndefined();
    expect(manifest.quickAction).toBeUndefined();
    expect(Object.keys(manifest.outbox ?? {})).toEqual(['reorder']);
    expect(registry.outboxHandler('home', 'reorder')).toBe(reorderHandler);
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('feed', { tab: { slot: 'feed', component: HomeScreen } })], { strict: true });

    expect(both.issues).toEqual([]);
    expect(both.modules.map((module) => module.id).sort()).toEqual(['feed', 'home']);
  });
});
