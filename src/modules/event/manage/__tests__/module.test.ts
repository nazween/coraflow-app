import { renderHook } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';

import { eventNoticeKeys } from '../../keys';
import manifest from '../../module';
import { resetSlots, useDetailActions, useHubHeaderAction } from '../../slots';
import { DetailActions } from '../components/DetailActions';
import { HubHeaderButtons } from '../components/HubHeaderButtons';
import { MANAGE_ROUTE, NEW_ROUTE, broadcastRoute, editRoute, manageListKey } from '../keys';

const registry = createRegistry([manifest], { strict: true });
const HOST = 'https://portal.coracoraresorts.com';

// Loading the manifest above ran `register.ts`, so the slots are filled until a test takes them away. This one must come first.
describe('the slots of part 1', () => {
  it('are filled by this part when the module is loaded', async () => {
    const { result } = await renderHook(() => ({ hub: useHubHeaderAction(), detail: useDetailActions() }));
    expect(result.current.hub).toBe(HubHeaderButtons);
    expect(result.current.detail).toBe(DetailActions);
    resetSlots();
  });
});

describe('the manifest with part 2', () => {
  it('is still valid, and has the identity part 1 gave it', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({ id: 'event', title: 'Events', icon: 'ticket', group: 'everyday', order: 60, entry: '/m/event', menuCap: 'event.menu' });
  });

  it('declares no quick action, tab or inbox section: Home names its own tile', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
  });

  it('has the three outbox kinds of part 1 and the four of part 2, each with both handlers', () => {
    const kinds = ['join', 'leave', 'team_join', 'create', 'update', 'delete', 'capacity'];
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual([...kinds].sort());
    for (const kind of kinds) {
      const handler = registry.outboxHandler('event', kind);
      expect(handler?.onDone).toEqual(expect.any(Function));
      expect(handler?.onRejected).toEqual(expect.any(Function));
    }
  });

  it('has no outbox kind for the broadcast: it is never queued for later', () => {
    expect(registry.outboxHandler('event', 'broadcast')).toBeUndefined();
  });

  it("makes the events stale the same way for a notice of part 2's writes", () => {
    const notice = { module: 'event', entity: 'event', id: 5, action: 'updated', version: 3 };
    expect(registry.noticeKeys(notice)).toEqual(eventNoticeKeys(notice));
  });
});

describe('the links of the website', () => {
  it.each([
    ['/portal/events', '/m/event/manage'],
    ['/portal/events/', '/m/event/manage'],
    [`${HOST}/portal/events`, '/m/event/manage'],
    ['/portal/events/upcoming', '/m/event'],
    ['/portal/events/history', '/m/event/history'],
    ['/portal/events/12/join', '/m/event/12/teams'],
    ['/events', '/m/event'],
  ])('maps %s to %s', (link, route) => {
    expect(registry.resolveWebUrl(link)).toBe(route);
  });
});

describe('the routes and keys of part 2', () => {
  it('are plain text', () => {
    expect(MANAGE_ROUTE).toBe('/m/event/manage');
    expect(NEW_ROUTE).toBe('/m/event/new');
    expect(editRoute(7)).toBe('/m/event/7/edit');
    expect(broadcastRoute('7')).toBe('/m/event/7/broadcast');
    expect(manageListKey).toEqual(['event', 'list', { scope: 'manage' }]);
  });
});
