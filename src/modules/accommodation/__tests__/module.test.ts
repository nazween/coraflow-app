import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Accommodation manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'accommodation',
      title: 'Accommodation',
      group: 'people',
      entry: '/m/accommodation',
      menuCap: 'accommodation.menu',
      persist: false,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('accommodation')).toBeDefined();
  });

  it('shows in the launcher for a person who holds accommodation.menu, and for nobody else', () => {
    expect(registry.visibleModules(['accommodation.menu']).map((m) => m.id)).toEqual(['accommodation']);
    expect(registry.visibleModules(['accommodation.access'])).toEqual([]);
  });

  it('is never written to the disk: it holds where people live', () => {
    expect(registry.noPersistModules()).toEqual(['accommodation']);
  });

  it('maps the website page to the screen', () => {
    expect(registry.resolveWebUrl('/accommodation')).toBe('/m/accommodation');
    expect(registry.resolveWebUrl('/accommodation/')).toBe('/m/accommodation');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/accommodation')).toBe('/m/accommodation');
  });

  it('opens on the block of the website page: the website keeps it in ?tab=', () => {
    expect(registry.resolveWebUrl('/accommodation?tab=B')).toBe('/m/accommodation?block=B');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/accommodation?tab=C')).toBe('/m/accommodation?block=C');
    // Nothing usable in the tab: the screen opens as usual (and falls back to the first block for one the server does not have).
    expect(registry.resolveWebUrl('/accommodation?tab=')).toBe('/m/accommodation');
    expect(registry.resolveWebUrl('/accommodation?tab=%20%20')).toBe('/m/accommodation');
    // Whatever the link carries is one value of the route's `block` parameter, nothing more.
    expect(registry.resolveWebUrl('/accommodation?tab=B%2Fother%3Fx%3D1')).toBe('/m/accommodation?block=B%2Fother%3Fx%3D1');
    expect(registry.resolveWebUrl('/accommodation?other=B')).toBe('/m/accommodation');
  });

  it('answers a notice about a room with the overview, and nothing else', () => {
    const notice = { module: 'accommodation', entity: 'room', id: 4, action: 'updated', version: 3 };
    expect(manifest.onNotice?.(notice)).toEqual([['accommodation', 'overview']]);
    expect(registry.noticeKeys(notice)).toEqual([['accommodation', 'overview']]);
  });

  it('has no outbox kinds: every write is online only', () => {
    expect(manifest.outbox).toBeUndefined();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('my_room')], { strict: true });
    expect(both.issues).toEqual([]);
  });
});
