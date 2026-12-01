/**
 * The routes /m/trip, /m/trip/[id] and /m/trip/[id]/participants through the real app: the route files, the boot gate and the
 * navigator, with the module's own manifest installed. It proves each file under src/app/m/trip is a route that renders its
 * screen with the id from the path, that the Apps tab has a tile for a person who holds trip.menu, and that a card opens its trip.
 */
import { act, configure, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { testManifest } from '../testing/manifest';
import { CAPS, createPortal, detail, installTripRoutes } from '../testing/portal';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

function portalServer() {
  const server = createFakeServer();
  const portal = createPortal([detail({ id: 7, name: 'Island walk', third_party: [{ id: 3, name: 'Sample Guest', organization: 'Sample Resort' }] })]);
  installTripRoutes(server, portal);
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a tile and a link do. */
async function openRoute(app: RoutedHarness, path: string, testID: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(path as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(path);
}

describe('/m/trip', () => {
  it('opens the upcoming trips from its route file', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [testManifest] });
    await openRoute(app, '/m/trip', 'trip-upcoming-screen');
    expect(await screen.findByText('Island walk')).toBeTruthy();
  });

  it('opens a trip when its card is pressed', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [testManifest] });
    await openRoute(app, '/m/trip', 'trip-upcoming-screen');

    await fireEvent.press(await screen.findByTestId('trip-card-7'));

    expect(await screen.findByTestId('trip-detail-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/trip/7');
    expect(await screen.findByTestId('trip-detail-name')).toHaveTextContent('Island walk');
  });

  it('has a tile in the Apps tab for a person who holds trip.menu, and the tile opens the list', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByText('Trips'));

    expect(await screen.findByTestId('trip-upcoming-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/trip');
  });

  it('has no tile for a person without trip.menu', async () => {
    await renderApp({ session: 'employee', caps: ['trip.access'], server: portalServer(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Trips')).toBeNull();
  });
});

describe('/m/trip/[id]', () => {
  it('opens one trip from its route file, with the id from the path', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/7', 'trip-detail-screen');

    expect(await screen.findByTestId('trip-join-join')).toBeTruthy();
    expect(server.requests('GET /trips/:id')[0].path).toBe('/trips/7');
  });

  it('shows "We can\'t find that trip" for an id the server does not know', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [testManifest] });
    await openRoute(app, '/m/trip/404', 'trip-detail-screen');
    expect(await screen.findByTestId('trip-detail-not-found')).toBeTruthy();
  });
});

describe('/m/trip/[id]/participants', () => {
  it('opens the people of one trip from its route file', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/7/participants', 'trip-participants-screen');

    expect(await screen.findByText('Sample Guest')).toBeTruthy();
    expect(server.requests('GET /trips/:id/participants')[0].path).toBe('/trips/7/participants');
  });
});
