import fs from 'node:fs';
import path from 'node:path';

import { resolveLink } from '@/lib/links';
import { createRegistry, searchModules } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';
import { eventIdParam } from '../hooks';
import { afterWriteKeys, eventKeys, eventListKey, eventNoticeKeys, participantsKey, teamsKey } from '../keys';

const registry = createRegistry([manifest], { strict: true });
const HOST = 'https://portal.coracoraresorts.com';

describe('the manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'event',
      title: 'Events',
      icon: 'ticket',
      group: 'everyday',
      order: 60,
      entry: '/m/event',
      menuCap: 'event.menu',
    });
    expect(manifest.keywords).toEqual(['party', 'sport', 'tournament']);
    expect(registry.issues).toEqual([]);
    expect(registry.get('event')).toBeDefined();
  });

  it('declares no quick action, tab or inbox section: Home names its own tile and opens /m/event', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
    expect(registry.quickActions(['event.access', 'event.menu'])).toEqual([]);
  });

  it('shows in the launcher only to a person who holds event.menu', () => {
    expect(registry.visibleModules(['event.menu']).map((m) => m.id)).toEqual(['event']);
    expect(registry.visibleModules(['event.access'])).toEqual([]);
  });

  it('is found by the launcher search under its title and each of its keywords', () => {
    const tiles = registry.visibleModules(['event.menu']);
    for (const word of ['Events', 'party', 'sport', 'tournament']) {
      expect(searchModules(word, tiles).map((m) => m.id)).toEqual(['event']);
    }
    expect(searchModules('zebra', tiles)).toEqual([]);
  });

  it('is kept in the disk cache like the other everyday modules', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('declares the three outbox kinds of part 1 (part 2 adds its own four, see manage/__tests__/module.test.ts), each with both handlers', () => {
    expect(Object.keys(manifest.outbox ?? {})).toEqual(expect.arrayContaining(['join', 'leave', 'team_join']));
    for (const kind of ['join', 'leave', 'team_join']) {
      const handler = registry.outboxHandler('event', kind);
      expect(handler?.onDone).toEqual(expect.any(Function));
      expect(handler?.onRejected).toEqual(expect.any(Function));
    }
    expect(registry.outboxHandler('event', 'broadcast')).toBeUndefined();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('trip')], { strict: true });
    expect(both.issues).toEqual([]);
  });
});

describe('what a notice makes stale', () => {
  const notice = { module: 'event', entity: 'event', id: 12, action: 'joined', version: 4 };

  it('is the lists, the event and its counts, plus Home\'s summary', () => {
    const keys = registry.noticeKeys(notice);
    expect(keys).toEqual(expect.arrayContaining([['event', 'list'], ['event', 'detail', 12], ['event', 'counts'], ['home', 'summary'], ['feed', 'list']]));
  });

  it('leaves the Inbox counts alone: nothing here waits on a person', () => {
    expect(eventNoticeKeys(notice)).not.toContainEqual(['notification', 'counts']);
  });

  it('reaches the teams and the participants of the event by the detail key\'s prefix', () => {
    const detail = ['event', 'detail', 12];
    expect(teamsKey(12).slice(0, 3)).toEqual(detail);
    expect(participantsKey(12).slice(0, 3)).toEqual(detail);
    // A route parameter and a notice's number make one key.
    expect(teamsKey('12')).toEqual(teamsKey(12));
    expect(eventKeys.detail('12')).toEqual(eventKeys.detail(12));
  });

  it('is the same for any action of any event', () => {
    for (const action of ['created', 'updated', 'deleted', 'capacity_changed', 'joined', 'left', 'team_joined']) {
      expect(registry.noticeKeys({ ...notice, action })).toContainEqual(['home', 'summary']);
    }
  });

  it('names the lists, the event and Home after a write of this module', () => {
    expect(afterWriteKeys(5)).toEqual([['event', 'list'], ['event', 'detail', 5], ['home', 'summary'], ['feed', 'list']]);
    expect(afterWriteKeys()).toEqual([['event', 'list'], ['event', 'detail'], ['home', 'summary'], ['feed', 'list']]);
  });

  it('keys each list by its scope', () => {
    expect(eventListKey('upcoming')).toEqual(['event', 'list', { scope: 'upcoming' }]);
    expect(eventListKey('history')).toEqual(['event', 'list', { scope: 'history' }]);
  });
});

describe('the links of the website', () => {
  it.each([
    ['/portal/events/upcoming', '/m/event'],
    ['/portal/events/upcoming/', '/m/event'],
    ['/portal/events/history', '/m/event/history'],
    ['/portal/events/12/join', '/m/event/12/teams'],
    ['/events', '/m/event'],
    [`${HOST}/portal/events/upcoming`, '/m/event'],
    [`${HOST}/portal/events/7/join`, '/m/event/7/teams'],
    [`${HOST}/events`, '/m/event'],
  ])('maps %s to %s', (link, route) => {
    expect(registry.resolveWebUrl(link)).toBe(route);
  });

  it('does not take other pages of the website', () => {
    expect(registry.resolveWebUrl('/eventsfoo')).toBeNull();
    expect(registry.resolveWebUrl('/portal/events/abc/def/ghi')).toBeNull();
  });

  const deps = (allowed: boolean) => ({ resolveWebUrl: registry.resolveWebUrl, can: (cap: string) => allowed && cap === 'event.access' });

  it('opens the right screen for a push, by its app route or by its web path', () => {
    expect(resolveLink({ route: '/m/event/12' }, deps(true))).toEqual({ route: '/m/event/12' });
    expect(resolveLink({ url: '/events' }, deps(true))).toEqual({ route: '/m/event' });
    expect(resolveLink({ url: '/portal/events/12/join' }, deps(true))).toEqual({ route: '/m/event/12/teams' });
  });

  it('sends a person without event.access to the inbox, never to the event', () => {
    expect(resolveLink({ route: '/m/event/12' }, deps(false))).toEqual({ fallback: 'inbox' });
    expect(resolveLink({ url: '/events' }, deps(false))).toEqual({ fallback: 'inbox' });
  });
});

describe('the route parameter', () => {
  it.each([
    ['12', 12],
    ['7', 7],
    [['5', '6'], 5],
  ])('reads %p as %p', (param, id) => {
    expect(eventIdParam(param)).toBe(id);
  });

  it.each([['0'], ['012'], ['abc'], ['-3'], ['1.5'], ['12345678901'], [''], [undefined], [[]]])('refuses %p', (param) => {
    expect(eventIdParam(param as string)).toBeNull();
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'event');
  const files = ['_layout.tsx', 'index.tsx', 'history.tsx', path.join('[id]', 'index.tsx'), path.join('[id]', 'teams.tsx'), path.join('[id]', 'participants.tsx')];

  it('has the six files of part 1', () => {
    for (const file of files) expect(fs.existsSync(path.join(routes, file))).toBe(true);
  });

  it('keeps them thin: they only render a screen of the module', () => {
    for (const file of files.filter((name) => name !== '_layout.tsx')) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(16);
      expect(source).toContain('@/modules/event/screens/');
    }
  });
});
