import fs from 'node:fs';
import path from 'node:path';

import { dehydrate } from '@tanstack/react-query';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { screen } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { createFakeServer, renderWithApp } from '@/testing';

import manifest from '../module';
import { SigninLogScreen } from '../screens/SigninLogScreen';
import { TrailScreen } from '../screens/TrailScreen';
import { UserLogScreen } from '../screens/UserLogScreen';
import { ADMIN_CAPS, installActivityLogRoutes, signinLog, trailEntry, userLog } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

describe('the manifest', () => {
  const registry = createRegistry([manifest]);

  it('is valid and says what the plan says', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({
      id: 'activity_log',
      title: 'Activity log',
      group: 'admin',
      entry: '/m/activity_log',
      menuCap: 'activity_log.menu',
      persist: false,
    });
    expect(registry.get('activity_log')).toBeDefined();
  });

  it('has no launcher tile: the menu key is one the server never grants, and access alone shows nothing', () => {
    expect(registry.visibleModules(['activity_log.access', 'activity_log.trail']).map((m) => m.id)).toEqual([]);
    // Only a person who held the menu key would see it, and nobody does.
    expect(registry.visibleModules(['activity_log.menu']).map((m) => m.id)).toEqual(['activity_log']);
  });

  it('is never written to disk', () => {
    expect(registry.noPersistModules()).toContain('activity_log');
  });

  it("opens the two screens from the website's two log pages", () => {
    expect(registry.resolveWebUrl('/activity/log')).toBe('/m/activity_log/users');
    expect(registry.resolveWebUrl('/activity/login/logout')).toBe('/m/activity_log/signins');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/activity/log')).toBe('/m/activity_log/users');
  });

  it('has no outbox, no inbox section, no tab and no quick action: it only reads', () => {
    expect(manifest.outbox).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
    expect(manifest.tab).toBeUndefined();
    expect(manifest.quickAction).toBeUndefined();
    expect(registry.outboxHandler('activity_log', 'anything')).toBeUndefined();
  });

  it('makes nothing stale on a notice, because the module has none', () => {
    expect(registry.noticeKeys({ module: 'activity_log', entity: 'log', id: 1, action: 'created', version: 3 })).toEqual([]);
  });
});

describe('privacy', () => {
  function persisted(client: Parameters<typeof dehydrate>[0], noPersistModules: Iterable<string>) {
    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules, storage: null });
    return dehydrate(client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);
  }

  it('writes no log or trail query to the persisted cache, whether or not the module is on the no-persist list', async () => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: [userLog(1)], signins: [signinLog(1)], trails: { 'trip/12': [trailEntry(1)] } });

    const users = await renderWithApp(<UserLogScreen />, { session: 'admin', caps: ADMIN_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Person 01');
    await users.unmount();
    resetNetMonitor();
    const signins = await renderWithApp(<SigninLogScreen />, { session: 'admin', caps: ADMIN_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Person 01 (TP9001)');
    await signins.unmount();
    resetNetMonitor();
    const trail = await renderWithApp(<TrailScreen type="trip" id="12" />, { session: 'admin', caps: ADMIN_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Person 01 (TP9001) changed the trip');

    // The cache does hold queries of the module ...
    const held = trail.client.getQueryCache().findAll({ queryKey: ['activity_log'] });
    expect(held.length).toBeGreaterThan(0);
    // ... and none of them reaches the dehydrated state. (A query of another module is written, so the filter is not simply off.)
    trail.client.setQueryData(['feed', 'list'], { data: [], meta: {} });
    const ours = (keys: readonly (readonly unknown[])[]) => keys.filter((key) => key[0] === 'feed' || key[0] === 'activity_log');
    expect(ours(persisted(trail.client, []))).toEqual([['feed', 'list']]);
    expect(ours(persisted(trail.client, createRegistry([manifest]).noPersistModules()))).toEqual([['feed', 'list']]);
  });
});

describe('screens and routes', () => {
  const root = path.join(__dirname, '..');
  const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'activity_log');

  it('has the four screens named in the plan', () => {
    const files = fs.readdirSync(path.join(root, 'screens')).filter((name) => name.endsWith('.tsx'));
    expect(files.sort()).toEqual(['LogsHomeScreen.tsx', 'SigninLogScreen.tsx', 'TrailScreen.tsx', 'UserLogScreen.tsx']);
  });

  it('blocks screenshots on every screen: the two that draw themselves call the hook, the two logs share one frame that does', () => {
    for (const file of [path.join('screens', 'LogsHomeScreen.tsx'), path.join('screens', 'TrailScreen.tsx'), path.join('components', 'LogScreen.tsx')]) {
      expect(fs.readFileSync(path.join(root, file), 'utf8')).toMatch(/useBlockScreenCapture\(\)/);
    }
    for (const name of ['UserLogScreen.tsx', 'SigninLogScreen.tsx']) {
      expect(fs.readFileSync(path.join(root, 'screens', name), 'utf8')).toContain('<LogScreen');
    }
    // The one hook that does it uses expo-screen-capture, with a key of its own for each screen (see screenCapture.test.tsx).
    const hooks = fs.readFileSync(path.join(root, 'hooks.ts'), 'utf8');
    expect(hooks).toContain("from 'expo-screen-capture'");
    expect(hooks).toMatch(/usePreventScreenCapture\(`activity_log:\$\{id\}`\)/);
  });

  it('keeps the route files thin: they only render a screen', () => {
    for (const file of ['index.tsx', 'users.tsx', 'signins.tsx', path.join('trail', '[type]', '[id].tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(15);
      expect(source).toContain('@/modules/activity_log/screens/');
    }
  });

  it('imports no other module: modules reach each other by route string only', () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
    for (const file of walk(root).filter((name) => /\.tsx?$/.test(name))) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source).not.toMatch(/from '@\/modules\/(?!activity_log)/);
    }
  });

  it('has no write call: the module only reads', () => {
    const source = fs.readFileSync(path.join(root, 'api.ts'), 'utf8');
    expect(source).not.toMatch(/api\.(post|put|patch|delete|upload)\(/);
  });

  it('has the stack layout and the four routes under /m/activity_log', () => {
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
    const tree = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(tree);
    for (const route of [
      'm/activity_log/_layout',
      'm/activity_log/index',
      'm/activity_log/users',
      'm/activity_log/signins',
      'm/activity_log/trail/[type]/[id]',
    ]) {
      expect(all).toContain(route);
    }
  });
});
