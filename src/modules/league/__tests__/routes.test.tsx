/**
 * The routes of /m/league through the real app: the route files, the boot gate and the navigator, with the module's own
 * manifest installed. It proves each file under src/app/m/league is a route that renders its screen, that the poster reads
 * its type from the path, that the Apps tab has a tile for the module, and that Back leaves a screen.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createRegistry } from '@/lib/modules';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { LEAGUE_CAPS, installLeagueRoutes, leagueState } from '../testing/fixtures';

// The saved cache of one test would reach the next one: these tests run with the league left out of it.
const testManifest = { ...manifest, persist: false };

jest.mock('@shopify/react-native-skia', () => ({
  makeImageFromView: jest.fn(),
  ImageFormat: { JPEG: 3, PNG: 4, WEBP: 6 },
}));

function portal() {
  const server = createFakeServer();
  installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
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

describe('/m/league', () => {
  it('opens the league from its route file', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league', 'league-screen');

    expect(await screen.findByText('Test National League 2026')).toBeTruthy();
    expect(await screen.findByTestId('standings-table')).toBeTruthy();
  });

  it('opens the league for the old Score Predictor link, once the link is resolved to the route', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    // The shell asks the registry for the route of a web path, then pushes what it answers.
    const route = createRegistry([testManifest]).resolveWebUrl('/score-predictor/anything');
    expect(route).toBe('/m/league');
    await act(async () => {
      router.push(route as never);
    });
    expect(await screen.findByTestId('league-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league');
  });

  it('shows the no access state for a person without league.access', async () => {
    const server = portal();
    const app = await renderApp({ session: 'employee', caps: ['me.access'], server, manifests: [testManifest] });
    await openRoute(app, '/m/league', 'league-screen');
    expect(await screen.findByTestId('league-forbidden')).toBeTruthy();
    expect(server.requests('GET /league')).toHaveLength(0);
  });

  it('is a tile in the Apps tab for a person who holds league.menu, and the tile opens the league', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByText('National League'));

    expect(await screen.findByTestId('league-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league');
  });

  it('has no tile for a person who does not hold league.menu (the Mobile menu setting is off)', async () => {
    await renderApp({ session: 'employee', caps: ['league.access'], server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('National League')).toBeNull();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league', 'league-screen');
    await screen.findByTestId('standings-table');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('league-screen')).toBeNull();
  });
});

describe('/m/league/poster/<type>', () => {
  it('reads the type from the path and draws the poster', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league/poster/knockout', 'poster-screen');

    expect(await screen.findByTestId('poster-preview')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Knockout poster' })).toBeTruthy();
    expect(screen.getByLabelText('Test National League 2026 poster: the knockout stage')).toBeTruthy();
  });

  it('draws the fixtures poster from its own path', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league/poster/fixtures', 'poster-screen');
    expect(await screen.findByTestId('poster-preview')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Fixtures poster' })).toBeTruthy();
  });

  it('shows "not found" for a type that is not a poster', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league/poster/results', 'poster-screen');
    expect(await screen.findByTestId('poster-not-found')).toBeTruthy();
  });

  it('opens from the Share button of the Fixtures tab and of the Knockout tab, and Back returns to the league', async () => {
    const app = await renderApp({ session: 'employee', caps: LEAGUE_CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/league', 'league-screen');
    await screen.findByTestId('standings-table');

    await fireEvent.press(screen.getByRole('radio', { name: 'Fixtures' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Share the fixtures poster' }));
    expect(await screen.findByTestId('poster-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league/poster/fixtures');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('league-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league');

    await fireEvent.press(screen.getByRole('radio', { name: 'Knockout' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Share the knockout poster' }));
    expect(await screen.findByTestId('poster-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/league/poster/knockout');
  });
});
