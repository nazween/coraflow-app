import { createRegistry } from '@/lib/modules';

import { JOIN_KIND, LEAVE_KIND } from '../api';
import { afterWriteKeys, participantsKey, tripDetailKey, tripKeys, tripListKey } from '../keys';
import manifest from '../module';
import { joinHandler, leaveHandler } from '../outbox';

const registry = createRegistry([manifest], { strict: true });

describe('the Trips manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'trip',
      title: 'Trips',
      icon: 'map',
      group: 'everyday',
      order: 50,
      entry: '/m/trip',
      menuCap: 'trip.menu',
      keywords: ['excursion', 'sandbank', 'island'],
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('trip')).toBeDefined();
  });

  it('declares no quick action: Home names its tile (upcoming_trips) and the tile opens /m/trip', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(registry.quickActions(['trip.access', 'trip.menu'])).toEqual([]);
  });

  it('is a launcher tile for a person who holds trip.menu, and only for them', () => {
    expect(registry.visibleModules(['trip.access', 'trip.menu']).map((module) => module.id)).toEqual(['trip']);
    expect(registry.visibleModules(['trip.access'])).toEqual([]);
  });

  it('is found by the words people type into the launcher search', () => {
    for (const word of ['excursion', 'sandbank', 'island']) expect(manifest.keywords).toContain(word);
  });

  it('opens /m/trip for the website pages of the upcoming trips', () => {
    expect(registry.resolveWebUrl('/portal/trips/upcoming')).toBe('/m/trip');
    expect(registry.resolveWebUrl('/trips')).toBe('/m/trip');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/trips')).toBe('/m/trip');
    // Part 2 (B-APP-06) added the manager's pages; manage/__tests__/module.test.ts pins them.
    expect(registry.resolveWebUrl('/portal/trips/history')).toBe('/m/trip/manage?tab=history');
  });

  it('has an outbox handler for join and for leave (part 2 adds the others, see manage/__tests__/module.test.ts)', () => {
    expect(Object.keys(manifest.outbox ?? {})).toEqual(expect.arrayContaining([JOIN_KIND, LEAVE_KIND]));
    expect(registry.outboxHandler('trip', 'join')).toBe(joinHandler);
    expect(registry.outboxHandler('trip', 'leave')).toBe(leaveHandler);
    expect(JOIN_KIND).toBe('join');
    expect(LEAVE_KIND).toBe('leave');
  });

  it('is saved on the phone, so the list and an opened trip read offline', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });
});

describe('what a trip notice makes stale', () => {
  const notice = { module: 'trip', entity: 'trip', id: 12, action: 'joined', version: 7 };

  it('is the list, that trip (and so its people), Home and the Feed: nothing waits on a person, so no Inbox counts', () => {
    const keys = registry.noticeKeys(notice);
    expect(keys).toContainEqual(['trip', 'list']);
    expect(keys).toContainEqual(['trip', 'detail', 12]);
    expect(keys).toContainEqual(['home', 'summary']);
    expect(keys).toContainEqual(['feed', 'list']);
    expect(keys).not.toContainEqual(['notification', 'counts']);
  });

  it('is every trip for a list-wide notice', () => {
    expect(registry.noticeKeys({ ...notice, id: null })).toContainEqual(['trip', 'detail']);
  });

  it('reaches the names of the trip too: their key is under the trip\'s own', () => {
    const [root] = tripDetailKey(12);
    expect(participantsKey(12).slice(0, 3)).toEqual([root, 'detail', 12]);
    expect(participantsKey('12')).toEqual(participantsKey(12));
  });
});

describe('the query keys', () => {
  it('all start with the module id', () => {
    for (const key of [tripListKey('upcoming'), tripDetailKey(3), participantsKey(3), ...afterWriteKeys(3), ...afterWriteKeys()]) {
      expect(key[0] === 'trip' || key[0] === 'home' || key[0] === 'feed').toBe(true);
    }
    expect(tripKeys.list()).toEqual(['trip', 'list']);
    expect(tripListKey('upcoming')).toEqual(['trip', 'list', { scope: 'upcoming' }]);
  });

  it('makes lists, the trip, Home and the Feed stale after a write of this module', () => {
    expect(afterWriteKeys(5)).toEqual([['trip', 'list'], ['trip', 'detail', 5], ['home', 'summary'], ['feed', 'list']]);
    expect(afterWriteKeys()[1]).toEqual(['trip', 'detail']);
  });
});
