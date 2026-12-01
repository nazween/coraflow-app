import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Departments manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'department',
      title: 'Departments',
      group: 'people',
      entry: '/m/department',
      menuCap: 'department.menu',
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('department')).toBeDefined();
  });

  it('is never in the launcher: nobody is granted department.menu, so no tile is drawn', () => {
    // The two keys the server does grant (HR and Admin) open the screen by route, but not the launcher.
    expect(registry.visibleModules(['department.access', 'department.manage'])).toEqual([]);
    expect(registry.visibleGroups(['department.access', 'department.manage'])).toEqual([]);
    // The tile would exist only for a person who held the menu key, which the server never sends.
    expect(registry.visibleModules(['department.menu']).map((m) => m.id)).toEqual(['department']);
  });

  it('keeps the list in the disk cache (a department name is not personal data)', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it("maps the website's departments page to the screen", () => {
    expect(registry.resolveWebUrl('/form/departments/page')).toBe('/m/department');
    expect(registry.resolveWebUrl('/form/departments/page/')).toBe('/m/department');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/form/departments/page?x=1')).toBe('/m/department');
    expect(registry.resolveWebUrl('/form/designations/page')).toBeNull();
  });

  it('answers a change notice with the list and the two forms that choose from it', () => {
    const notice = { module: 'department', entity: 'list', id: null, action: 'updated', version: 7 };
    const wanted = [['department', 'list'], ['employee', 'options'], ['career', 'options']];

    expect(manifest.onNotice?.(notice)).toEqual(wanted);
    expect(registry.noticeKeys(notice)).toEqual(wanted);
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('employee')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((m) => m.id).sort()).toEqual(['department', 'employee']);
  });
});
