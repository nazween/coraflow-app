/**
 * The manifest of the service charge (acceptance 1): its identity, the two website pages it opens, what a change notice makes stale,
 * its quick action, and that it has no outbox kinds because saving and deleting need a connection.
 */
import { matchQuery } from '@tanstack/react-query';

import { createRegistry, searchModules } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
// The notice helper on its own: this file mocks nothing, and the whole of "@/testing" would load the app shell for one function.
import { fakeNotice } from '@/testing/notices';
import { iconNames } from '@/ui/Icon';

import { currentKey, listKey, manageKey } from '../keys';
import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Service Charge manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'service_charge',
      title: 'Service Charge',
      group: 'everyday',
      entry: '/m/service_charge',
      menuCap: 'service_charge.menu',
      persist: true,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('service_charge')).toBe(manifest);
  });

  it('has an icon of the design set', () => {
    expect(iconNames).toContain(manifest.icon);
  });

  it('shows in the launcher for a person who holds service_charge.menu, and for nobody else', () => {
    expect(registry.visibleModules(['service_charge.menu']).map((m) => m.id)).toEqual(['service_charge']);
    expect(registry.visibleModules(['service_charge.access', 'service_charge.manage'])).toEqual([]);
  });

  it('is written to the disk: the amounts are the same for everybody and may be read offline', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('is found by the launcher search on its keywords', () => {
    const shown = registry.visibleModules(['service_charge.menu']);
    expect(searchModules('charge', shown)).toEqual([manifest]);
    expect(searchModules('sc', shown)).toEqual([manifest]);
  });
});

describe('the website pages it opens', () => {
  it('the public page opens the screen, and the manager page the manage screen', () => {
    expect(registry.resolveWebUrl('/service-charge')).toBe('/m/service_charge');
    expect(registry.resolveWebUrl('/service-charge/')).toBe('/m/service_charge');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/service-charge')).toBe('/m/service_charge');
    expect(registry.resolveWebUrl('/admin/service-charge')).toBe('/m/service_charge/manage');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/admin/service-charge?page=2')).toBe('/m/service_charge/manage');
  });

  it('claims no other path', () => {
    expect(registry.resolveWebUrl('/service-charge/current')).toBeNull();
    expect(registry.resolveWebUrl('/admin')).toBeNull();
  });
});

describe('a change notice', () => {
  const noticeKeys = [['service_charge', 'list'], ['service_charge', 'current'], ['service_charge', 'manage'], ['home', 'summary']];

  it.each(['created', 'updated', 'deleted'] as const)('about a charge (%s) makes the list, the first paint, the manage list and Home stale', (action) => {
    const notice = fakeNotice('service_charge', 'charge', 100, action, 4711);
    expect(manifest.onNotice?.(notice)).toEqual(noticeKeys);
    expect(registry.noticeKeys(notice)).toEqual(noticeKeys);
  });

  it('is the same for a notice that names no month', () => {
    const notice = fakeNotice('service_charge', 'charge', null, 'updated');
    expect(registry.noticeKeys(notice)).toEqual(noticeKeys);
  });

  it('reaches every page of the manage list, and the two reads by the keys the screens use', () => {
    const keys = registry.noticeKeys(fakeNotice('service_charge', 'charge', 100, 'updated'));
    const reaches = (queryKey: readonly unknown[]) => keys.some((key) => matchQuery({ queryKey: key }, { queryKey: [...queryKey] } as never));
    expect(reaches(listKey())).toBe(true);
    expect(reaches(currentKey())).toBe(true);
    expect(reaches(manageKey(1))).toBe(true);
    expect(reaches(manageKey(3))).toBe(true);
    expect(reaches(['service_charge', 'something-else'])).toBe(false);
  });
});

describe('its quick action', () => {
  it('is the one the server names in GET /home, for everybody who may open the screen', () => {
    expect(manifest.quickAction).toEqual({ key: 'service_charge', cap: 'service_charge.access', route: '/m/service_charge' });
    const actions = registry.quickActions(['service_charge.access']);
    expect(actions.map((action) => [action.key, action.route, action.module, action.title, action.icon])).toEqual([['service_charge', '/m/service_charge', 'service_charge', 'Service Charge', manifest.icon]]);
  });

  it('is offered to nobody without the access key', () => {
    expect(registry.quickActions(['service_charge.menu', 'service_charge.manage'])).toEqual([]);
  });
});

describe('its writes', () => {
  it('have no outbox kinds: saving and deleting a month are online only', () => {
    expect(manifest.outbox).toBeUndefined();
    expect(registry.outboxHandler('service_charge', 'charge.save')).toBeUndefined();
  });
});

describe('next to other modules', () => {
  it('does not clash in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('city_ledger'), fakeManifest('home')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.get('service_charge')).toBe(manifest);
  });
});
