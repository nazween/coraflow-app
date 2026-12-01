/**
 * The route /m/freedom_menu through the real app: the route file, the boot gate and the navigator, with the module's own manifest
 * installed. It proves the file under src/app/m/freedom_menu is a route that renders the screen, that the Apps tab has a tile for a
 * person who holds freedom_menu.menu and opens the screen from it, and that the Back button leaves it.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { CAPS, installMenuRoute } from '../testing/portal';

beforeEach(() => resetNetMonitor());

function portalServer() {
  const server = createFakeServer();
  installMenuRoute(server);
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as the tile and a link do. */
async function openScreen(app: RoutedHarness) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push('/m/freedom_menu');
  });
  expect(await screen.findByTestId('freedom-menu-screen')).toBeTruthy();
  expect(app.pathname()).toBe('/m/freedom_menu');
}

describe('/m/freedom_menu', () => {
  it('opens the screen from its route file and shows the price list', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByText('Water 500 ml')).toBeTruthy();
    expect(screen.getByText('$2.50')).toBeTruthy();
    expect(server.requests('GET /freedom-menu')).toHaveLength(1);
  });

  it('shows the forbidden state on the route for a person without freedom_menu.access, and asks the server for nothing', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: ['freedom_menu.menu'], server, manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByTestId('freedom-menu-forbidden')).toBeTruthy();
    expect(server.requests('GET /freedom-menu')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds freedom_menu.menu, and the tile opens the screen', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByText('Freedom Menu'));

    expect(await screen.findByTestId('freedom-menu-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/freedom_menu');
  });

  it('has no tile for a person without freedom_menu.menu', async () => {
    await renderApp({ session: 'employee', caps: ['freedom_menu.access'], server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Freedom Menu')).toBeNull();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await openScreen(app);
    await screen.findByText('Water 500 ml');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('freedom-menu-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/freedom_menu');
  });
});
