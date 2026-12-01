import fs from 'node:fs';
import path from 'node:path';

import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';

import { resolveLink } from '@/lib/links';
import { createRegistry, searchModules } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import manifest from '../module';
import * as shared from '../shared';

const registry = createRegistry([manifest], { strict: true });
const HOST = 'https://portal.coracoraresorts.com';

describe('the manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'league',
      title: 'National League',
      group: 'everyday',
      entry: '/m/league',
      menuCap: 'league.menu',
    });
    expect(manifest.keywords).toEqual(expect.arrayContaining(['football', 'league', 'scores', 'fixtures', 'predictor']));
    expect(registry.issues).toEqual([]);
    expect(registry.get('league')).toBeDefined();
  });

  it('shows in the launcher only to a person who holds league.menu', () => {
    expect(registry.visibleModules(['league.menu']).map((m) => m.id)).toEqual(['league']);
    expect(registry.visibleModules(['league.access'])).toEqual([]);
  });

  it('is found by the launcher search under its title and each of its keywords', () => {
    const tiles = registry.visibleModules(['league.menu']);
    for (const word of ['National League', 'football', 'scores', 'fixtures', 'predictor']) {
      expect(searchModules(word, tiles).map((m) => m.id)).toEqual(['league']);
    }
    expect(searchModules('zebra', tiles)).toEqual([]);
  });

  it('keeps the league in the disk cache (public scores are not private data)', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('has no outbox: a result needs the server answer for the version check', () => {
    expect(manifest.outbox).toBeUndefined();
    expect(registry.outboxHandler('league', 'anything')).toBeUndefined();
  });

  it('makes only the state stale on a league notice, and nothing else', () => {
    const notice = { module: 'league', entity: 'state', id: null, action: 'updated', version: 9 };
    expect(manifest.onNotice?.(notice)).toEqual([['league', 'state']]);
    expect(registry.noticeKeys(notice)).toEqual([['league', 'state']]);
    // The same answer whatever the notice says about the entity.
    expect(manifest.onNotice?.({ ...notice, entity: 'match', id: 12 })).toEqual([['league', 'state']]);
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('feed')], { strict: true });
    expect(both.issues).toEqual([]);
  });
});

describe('the old links (NL-04)', () => {
  it.each([
    ['/national-league'],
    ['/national-league/'],
    ['/score-predictor'],
    ['/score-predictor/'],
    ['/score-predictor/anything'],
    ['/score-predictor/anything?x=1'],
    [`${HOST}/score-predictor/anything`],
    [`${HOST}/national-league`],
  ])('maps %s to /m/league', (link) => {
    expect(registry.resolveWebUrl(link)).toBe('/m/league');
  });

  it('does not take other pages of the website', () => {
    expect(registry.resolveWebUrl('/score-predictors')).toBeNull();
    expect(registry.resolveWebUrl('/national-leagues')).toBeNull();
    expect(registry.resolveWebUrl('/leagues')).toBeNull();
  });

  const deps = (allowed: boolean) => ({ resolveWebUrl: registry.resolveWebUrl, can: (cap: string) => allowed && cap === 'league.access' });

  it.each([
    ['a push that carries the old web path', { url: '/score-predictor/anything' }],
    ['a push with only the national league path', { url: '/national-league' }],
    ['a universal link to the old path', `${HOST}/score-predictor/anything`],
    ['a bare web path', '/score-predictor/anything'],
    ['the bare predictor path', '/score-predictor'],
  ])('resolveLink opens the league for %s', (_name, input) => {
    expect(resolveLink(input as never, deps(true))).toEqual({ route: '/m/league' });
  });

  it('resolveLink also takes the app route itself, from a push that carries one', () => {
    expect(resolveLink({ route: '/m/league', url: '/somewhere/else' }, deps(true))).toEqual({ route: '/m/league' });
    expect(resolveLink({ route: '/m/league/poster/fixtures' }, deps(true))).toEqual({ route: '/m/league/poster/fixtures' });
  });

  it('resolveLink sends a person without league.access to the inbox, never to the league', () => {
    expect(resolveLink('/score-predictor/anything', deps(false))).toEqual({ fallback: 'inbox' });
  });
});

describe('the routes', () => {
  interface RouteNode {
    route: string;
    children: RouteNode[];
    type: string;
  }
  function names(node: RouteNode, prefix = ''): string[] {
    const here = node.route === '' ? prefix : prefix === '' ? node.route : `${prefix}/${node.route}`;
    const own = node.type === 'route' || node.type === 'layout' ? [node.type === 'layout' ? `${here}/_layout` : here] : [];
    return [...own, ...node.children.flatMap((child) => names(child, here))];
  }

  it('has the stack layout, the league and the poster under /m/league', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of ['m/league/_layout', 'm/league/index', 'm/league/poster/[type]']) {
      expect(all).toContain(route);
    }
  });

  it('keeps the route files thin: they only render a screen', () => {
    const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'league');
    for (const file of ['index.tsx', path.join('poster', '[type].tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(15);
      expect(source).toContain('@/modules/league/screens/');
    }
  });
});

describe('shared.ts, which the editor screens (D-APP-07) import', () => {
  it('exports the state hook, the team badge and the helpers they reuse', () => {
    for (const name of [
      'useLeagueState',
      'TeamBadge',
      'FlagHeadersProvider',
      'useFlagHeaders',
      'TrophyImage',
      'StatusPill',
      'leagueKeys',
      'LEAGUE_STATE_KEY',
      'parseLeagueState',
      'teamIndex',
      'sideName',
      'matchStatus',
      'STATUS_LOOK',
    ]) {
      expect(shared).toHaveProperty(name);
      expect((shared as Record<string, unknown>)[name]).toBeDefined();
    }
  });
});
