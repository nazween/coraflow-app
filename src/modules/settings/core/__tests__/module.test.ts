import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../../module';
import { settingsKeys, settingsNoticeKeys } from '../keys';

const registry = createRegistry([manifest], { strict: true });

describe('the Settings manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'settings',
      title: 'Settings',
      group: 'admin',
      entry: '/m/settings',
      menuCap: 'settings.menu',
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('settings')).toBeDefined();
  });

  it('shows a tile only to a person who holds settings.menu (role Admin), not to one who only has settings.access', () => {
    expect(registry.visibleModules(['settings.menu']).map((m) => m.id)).toEqual(['settings']);
    expect(registry.visibleModules(['settings.access'])).toEqual([]);
    expect(registry.visibleGroups(['settings.menu']).map((group) => group.group)).toEqual(['admin']);
  });

  it('maps the three website pages to the three app routes', () => {
    expect(registry.resolveWebUrl('/company/settings/page')).toBe('/m/settings');
    expect(registry.resolveWebUrl('/admin/notification-settings')).toBe('/m/settings/notifications');
    expect(registry.resolveWebUrl('/admin/permission-management')).toBe('/m/settings/permissions');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/company/settings/page?tab=scraper')).toBe('/m/settings');
    expect(registry.resolveWebUrl('/admin/something-else')).toBeNull();
  });

  it('answers a change notice with every settings query and every feed settings query', () => {
    const notice = { module: 'settings', entity: 'config', id: null, action: 'updated', version: 3 };
    const wanted = [['settings'], ['feed_settings']];

    expect(manifest.onNotice?.(notice)).toEqual(wanted);
    expect(registry.noticeKeys(notice)).toEqual(wanted);
    expect(settingsNoticeKeys()).toEqual(wanted);
  });

  it('starts every key it builds with the module id', () => {
    expect(settingsKeys.custom('overview')[0]).toBe('settings');
    expect(settingsKeys.all()).toEqual(['settings']);
  });

  it('keeps its answers in the disk cache (nothing here is personal data; the approvers query opts out itself)', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('does not clash with a sibling module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('feed_settings')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((m) => m.id).sort()).toEqual(['feed_settings', 'settings']);
  });
});
