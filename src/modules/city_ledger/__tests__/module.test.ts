import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });
const notice = (overrides: Record<string, unknown> = {}) => ({ module: 'city_ledger', entity: 'ledger', id: null, action: 'updated', version: 1, ...overrides });

describe('the City Ledger manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'city_ledger',
      title: 'City Ledger',
      group: 'everyday',
      entry: '/m/city_ledger',
      menuCap: 'city_ledger.menu',
      persist: false,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('city_ledger')).toBeDefined();
  });

  it('is a launcher tile for a person who holds city_ledger.menu, and only for them', () => {
    expect(registry.visibleModules(['city_ledger.access', 'city_ledger.menu']).map((module) => module.id)).toEqual(['city_ledger']);
    expect(registry.visibleModules(['city_ledger.access'])).toEqual([]);
  });

  it('is never written to disk: financial data stays in memory', () => {
    expect(manifest.persist).toBe(false);
    expect(registry.noPersistModules()).toEqual(['city_ledger']);
  });

  it("maps the website's ledger pages to the app routes: the person's own, all staff, and one person's", () => {
    expect(registry.resolveWebUrl('/city-ledger')).toBe('/m/city_ledger');
    expect(registry.resolveWebUrl('/admin/city-ledger')).toBe('/m/city_ledger/admin');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/city-ledger')).toBe('/m/city_ledger');
    // The employee profile (Wave D) reaches a person's ledger through this one.
    expect(registry.resolveWebUrl('/admin/city-ledger/staff/TEST0001')).toBe('/m/city_ledger/admin/TEST0001');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/admin/city-ledger/staff/TEST0001?month=2026-11')).toBe(
      '/m/city_ledger/admin/TEST0001',
    );
  });

  it('leads a staff page whose code is not a staff code to the list, and takes no other page of the ledger', () => {
    expect(registry.resolveWebUrl('/admin/city-ledger/staff/not%20a%20code')).toBe('/m/city_ledger/admin');
    expect(registry.resolveWebUrl('/admin/city-ledger/staff/with%2Fa%2Fslash')).toBeNull();
    // The website's export page is a file, not a screen of the app.
    expect(registry.resolveWebUrl('/admin/city-ledger/export')).toBeNull();
    expect(registry.resolveWebUrl('/admin/city-ledger/staff/TEST0001/extra')).toBeNull();
  });

  it('answers the ledger notice with the mine, current and admin keys and the Home summary', () => {
    expect(registry.noticeKeys(notice())).toEqual([
      ['city_ledger', 'mine'],
      ['city_ledger', 'current'],
      ['city_ledger', 'admin'],
      ['home', 'summary'],
    ]);
  });

  it('offers a quick action for everyone with city_ledger.access, to the screen', () => {
    expect(manifest.quickAction).toEqual({ key: 'city_ledger', cap: 'city_ledger.access', route: '/m/city_ledger' });
    expect(registry.quickActions(['city_ledger.access']).map((action) => [action.key, action.route])).toEqual([['city_ledger', '/m/city_ledger']]);
    expect(registry.quickActions([])).toEqual([]);
  });

  it('has no tab, inbox section or outbox handler: the limit and an amount edit are online only', () => {
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
    expect(manifest.outbox).toBeUndefined();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('wifi')], { strict: true });
    expect(both.issues).toEqual([]);
  });
});
