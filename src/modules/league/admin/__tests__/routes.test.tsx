/**
 * The routes of /m/league/admin through the real app: the route files, the boot gate and the navigator, with the league's own
 * manifest installed. It proves each file under src/app/m/league/admin is a route that renders its screen (nested in the
 * league's stack), that the route files stay thin, and that Back leaves a screen for the one it was opened from.
 */
import fs from 'node:fs';
import path from 'node:path';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';

import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { EDITOR_CAPS } from '../../testing/fixtures';
import { installFakeLeague } from '../testing/fakeLeague';
import { testManifest } from '../testing/helpers';

jest.mock('@shopify/react-native-skia', () => ({
  makeImageFromView: jest.fn(),
  ImageFormat: { JPEG: 3, PNG: 4, WEBP: 6 },
}));

const ROUTES: [string, string][] = [
  ['/m/league/admin', 'league-admin-menu'],
  ['/m/league/admin/matches', 'league-admin-matches'],
  ['/m/league/admin/teams', 'league-admin-teams'],
  ['/m/league/admin/settings', 'league-admin-settings'],
  ['/m/league/admin/log', 'league-admin-log'],
];

function portal() {
  const server = createFakeServer();
  installFakeLeague(server, { results: { 1: [2, 1] } });
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a link or a push does. */
async function openRoute(app: RoutedHarness, href: string, testID: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(href);
}

describe.each(ROUTES)('%s', (href, testID) => {
  it('opens from its route file', async () => {
    const app = await renderApp({ session: 'admin', caps: EDITOR_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, href, testID);
    expect(screen.queryByTestId('league-admin-forbidden')).toBeNull();
  });

  it('shows the "no access" state to a person who is not an editor', async () => {
    const server = createFakeServer();
    installFakeLeague(server, { canEdit: false });
    const app = await renderApp({ session: 'employee', caps: ['league.access', 'league.menu'], server, manifests: [testManifest] });
    await openRoute(app, href, testID);
    expect(await screen.findByTestId('league-admin-forbidden')).toBeTruthy();
  });
});

describe('moving between the screens', () => {
  it('goes from the menu to Matches and back with the Back button', async () => {
    const app = await renderApp({ session: 'admin', caps: EDITOR_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league/admin', 'league-admin-menu');

    await fireEvent.press(await screen.findByTestId('league-admin-matches-row'));
    expect(await screen.findByTestId('league-admin-matches')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league/admin/matches');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('league-admin-menu')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league/admin');
  });

  it('opens from the Manage row of the league screen', async () => {
    const app = await renderApp({ session: 'admin', caps: EDITOR_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league', 'league-screen');

    await fireEvent.press(await screen.findByTestId('league-manage'));

    expect(await screen.findByTestId('league-admin-menu')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league/admin');
  });
});

describe('the route files', () => {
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

  it('are routes of the league stack', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of ['m/league/_layout', 'm/league/admin/index', 'm/league/admin/matches', 'm/league/admin/teams', 'm/league/admin/settings', 'm/league/admin/log']) {
      expect(all).toContain(route);
    }
  });

  it('only render a screen of the editor', () => {
    const routes = path.join(__dirname, '..', '..', '..', '..', 'app', 'm', 'league', 'admin');
    const files = fs.readdirSync(routes).filter((file) => file.endsWith('.tsx'));
    expect(files.sort()).toEqual(['index.tsx', 'log.tsx', 'matches.tsx', 'settings.tsx', 'teams.tsx']);
    for (const file of files) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(15);
      expect(source).toContain('@/modules/league/admin/screens/');
    }
  });
});
