/**
 * The manifest of My Room (wave C plan section 9, parity row ACC-14): its identity, the quick action whose key must be the
 * website's own id, the web path of its page, and which queries a change notice makes stale (the room on screen and Home's
 * summary, which draws the room card and the tile).
 */
import type { QueryClient } from '@tanstack/react-query';

import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { resolveLink } from '@/lib/links';
import { invalidateForNotice } from '@/lib/query';
import { createTestQueryClient, fakeNotice } from '@/testing';

import { MY_ROOM_TITLE } from '../format';
import { HOME_SUMMARY, MY_ROOM_ACCESS_CAP, MY_ROOM_KEY, MY_ROOM_ROUTE, ROOM_ROOT, myRoomKeys, myRoomNoticeKeys } from '../keys';
import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

/** What the shell does with a notice that arrives: it asks the registry for the keys and invalidates them. */
async function invalidate(client: QueryClient, module: string, entity: string, id: number | string | null, action: string): Promise<void> {
  await invalidateForNotice(client, registry.noticeKeys(fakeNotice(module, entity, id, action)));
}

describe('the My Room manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'my_room',
      title: 'My Room',
      icon: 'bed',
      group: 'everyday',
      entry: '/m/my_room',
      menuCap: 'my_room.menu',
      persist: true,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('my_room')).toBe(manifest);
  });

  it('is a launcher tile for a person who holds my_room.menu, and only for them', () => {
    expect(registry.visibleModules(['my_room.access', 'my_room.menu']).map((module) => module.id)).toEqual(['my_room']);
    expect(registry.visibleModules(['my_room.access'])).toEqual([]);
    expect(registry.visibleModules([])).toEqual([]);
  });

  it('is found by the words people type into the launcher search', () => {
    expect(manifest.keywords).toEqual(expect.arrayContaining(['room', 'accommodation', 'captain', 'roommates']));
  });

  it('is saved on the phone, so the room reads offline', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('declares no tab, inbox section or outbox handler: nothing here waits on a person and nothing is written', () => {
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
    expect(manifest.outbox).toBeUndefined();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('home'), fakeManifest('city_ledger')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((module) => module.id).sort()).toEqual(['city_ledger', 'home', 'my_room']);
  });
});

describe('the quick action', () => {
  it('has exactly the key of the website, because the saved order of Home tiles uses it', () => {
    expect(manifest.quickAction).toEqual({ key: 'my_room', cap: 'my_room.access', route: '/m/my_room' });
  });

  it('is offered to a person who holds my_room.access, with the tile of the manifest', () => {
    expect(registry.quickActions(['my_room.access'])).toEqual([
      { key: 'my_room', cap: MY_ROOM_ACCESS_CAP, route: MY_ROOM_ROUTE, module: 'my_room', title: MY_ROOM_TITLE, icon: 'bed' },
    ]);
    expect(registry.quickActions(['my_room.menu'])).toEqual([]);
  });
});

describe("the website's page", () => {
  const mayOpen = { resolveWebUrl: registry.resolveWebUrl, can: () => true };

  it('/my-room opens this screen', () => {
    expect(manifest.links).toHaveLength(1);
    expect(manifest.links?.[0].web).toBe('/my-room');
    expect(registry.resolveWebUrl('/my-room')).toBe('/m/my_room');
    expect(registry.resolveWebUrl('/my-room/')).toBe('/m/my_room');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/my-room')).toBe('/m/my_room');
    // The managers' overview is another module's page.
    expect(registry.resolveWebUrl('/accommodation')).toBeNull();
  });

  it('is where the accommodation pushes land: the shell maps each of them to /m/my_room', () => {
    for (const type of ['accommodation_assigned', 'accommodation_leader', 'accommodation_removed']) {
      // The website's push carries the page path; a push with the app extras carries the route.
      expect(resolveLink({ type, url: '/my-room' }, mayOpen)).toEqual({ route: '/m/my_room' });
      expect(resolveLink({ type, url: '/my-room', route: '/m/my_room' }, mayOpen)).toEqual({ route: '/m/my_room' });
    }
  });

  it('falls back to the Inbox for a person who does not hold my_room.access', () => {
    const result = resolveLink(
      { type: 'accommodation_assigned', url: '/my-room', notification_id: '77' },
      { resolveWebUrl: registry.resolveWebUrl, can: () => false },
    );
    expect(result).toEqual({ fallback: 'inbox', notificationId: '77' });
  });
});

describe('a change notice', () => {
  it('makes the room and Home’s summary stale: the room card and the tile of Home show this room', () => {
    expect(manifest.onNotice).toBe(myRoomNoticeKeys);

    for (const id of [null, 12, 'A-07']) {
      for (const action of ['updated', 'created', 'deleted']) {
        expect(registry.noticeKeys(fakeNotice('my_room', 'room', id, action))).toEqual([['my_room', 'detail'], ['home', 'summary']]);
      }
    }
    // An entity the app does not know yet still refreshes the one thing the module holds.
    expect(registry.noticeKeys(fakeNotice('my_room', 'photo', 5, 'deleted'))).toEqual([['my_room', 'detail'], ['home', 'summary']]);
  });

  it('does not touch the Inbox counts: a room never waits on a person', () => {
    const stale = registry.noticeKeys(fakeNotice('my_room', 'room', null, 'updated'));

    expect(stale).not.toContainEqual(['notification', 'counts']);
    expect(stale).toHaveLength(2);
  });

  it('really invalidates the room the screen holds, and Home’s summary, and nothing else', async () => {
    const client = createTestQueryClient();
    client.setQueryData(MY_ROOM_KEY, { data: null, meta: {} });
    client.setQueryData(HOME_SUMMARY, { data: null, meta: {} });
    client.setQueryData(['notification', 'counts'], { data: null, meta: {} });
    client.setQueryData(['accommodation', 'overview'], { data: null, meta: {} });

    await invalidate(client, 'my_room', 'room', null, 'updated');

    expect(client.getQueryState(MY_ROOM_KEY)?.isInvalidated).toBe(true);
    expect(client.getQueryState(HOME_SUMMARY)?.isInvalidated).toBe(true);
    expect(client.getQueryState(['notification', 'counts'])?.isInvalidated).toBe(false);
    expect(client.getQueryState(['accommodation', 'overview'])?.isInvalidated).toBe(false);
    client.clear();
  });

  it('leaves the room alone for a notice of another module', async () => {
    const client = createTestQueryClient();
    client.setQueryData(MY_ROOM_KEY, { data: null, meta: {} });

    await invalidate(client, 'exit_pass', 'pass', 12, 'approved');

    expect(client.getQueryState(MY_ROOM_KEY)?.isInvalidated).toBe(false);
    client.clear();
  });
});

describe('the query keys', () => {
  it('start with the module id, and the room is the one detail of the module', () => {
    expect(MY_ROOM_KEY[0]).toBe('my_room');
    expect(MY_ROOM_KEY).toEqual(['my_room', 'detail', 'me']);
    expect(MY_ROOM_KEY).toEqual(myRoomKeys.detail('me'));
    expect([...ROOM_ROOT]).toEqual(['my_room', 'detail']);
    expect([...HOME_SUMMARY]).toEqual(['home', 'summary']);
  });
});
