import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Sign-in methods manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'signin_admin',
      title: 'Sign-in methods',
      group: 'admin',
      entry: '/m/signin_admin',
      menuCap: 'signin_admin.menu',
      persist: false,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('signin_admin')).toBeDefined();
  });

  it('has no launcher tile: nobody is granted signin_admin.menu, so nothing is drawn', () => {
    expect(registry.visibleModules(['signin_admin.access'])).toEqual([]);
    expect(registry.visibleGroups(['signin_admin.access'])).toEqual([]);
    // The tile would exist only for a person who held the menu key, which the server never sends.
    expect(registry.visibleModules(['signin_admin.menu']).map((m) => m.id)).toEqual(['signin_admin']);
  });

  it('is never written to disk (it is HR data about one person)', () => {
    expect(registry.noPersistModules()).toContain('signin_admin');
  });

  it('answers a change notice with that person, or with every person when the notice has no id', () => {
    const one = { module: 'signin_admin', entity: 'person', id: 12, action: 'updated', version: 3 };
    const all = { module: 'signin_admin', entity: 'person', id: null, action: 'updated', version: 4 };

    expect(manifest.onNotice?.(one)).toEqual([['signin_admin', 'detail', 12]]);
    expect(manifest.onNotice?.(all)).toEqual([['signin_admin', 'detail']]);
    expect(registry.noticeKeys(one)).toEqual([['signin_admin', 'detail', 12]]);
  });

  it('has no web link, outbox kind or push route (the plan gives none)', () => {
    expect(manifest.links ?? []).toEqual([]);
    expect(manifest.outbox).toBeUndefined();
    expect(registry.resolveWebUrl('/admin/signin-methods')).toBeNull();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('employee')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((m) => m.id).sort()).toEqual(['employee', 'signin_admin']);
  });
});
