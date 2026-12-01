/**
 * The route files of src/app, read by expo-router's own route builder: every file the shell owns has a default export and
 * lands where the navigator expects it (the five tabs, the lock, update and web screens, the index, the not-found page), the
 * sign-in group is intact, and nothing else (such as a test file) became a route by accident.
 */
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { getRoutes } from 'expo-router/build/getRoutes';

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

describe('src/app', () => {
  const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
  const all = names(root);

  it('has the five tabs under one tab layout', () => {
    for (const tab of ['home', 'feed', 'apps', 'inbox', 'me']) expect(all).toContain(`(tabs)/${tab}`);
    expect(all).toContain('(tabs)/_layout');
  });

  it('has the lock, update-required, web and not-found screens, and the index', () => {
    for (const route of ['index', 'lock', 'update-required', 'web', '+not-found']) expect(all).toContain(route);
  });

  it('keeps the sign-in group and the hand-off route', () => {
    for (const route of ['(auth)/sign-in', '(auth)/pin', '(auth)/forgot', '(auth)/forced-password', '(auth)/forced-pin', 'handoff']) {
      expect(all).toContain(route);
    }
    expect(all).toContain('(auth)/_layout');
  });

  it('has a root layout', () => {
    expect(root.type).toBe('layout');
  });

  it('does not turn a test file or the native-intent file into a route', () => {
    expect(all.some((route) => route.includes('__tests__') || route.includes('native-intent'))).toBe(false);
  });
});
