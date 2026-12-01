/**
 * The route /m/wifi through the real app: the route file, the boot gate and the navigator, with the module's own manifest installed.
 * It proves the file under src/app/m/wifi is a route that renders the screen, that the Apps tab has a tile for a person who holds
 * wifi.menu and opens the screen from it, and that the Back button leaves it.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { CAPS } from '../testing/open';
import { installWifiRoutes } from '../testing/portal';

jest.mock('../copy', () => ({ copyText: jest.fn() }));

beforeEach(() => resetNetMonitor());

function portalServer() {
  const server = createFakeServer();
  installWifiRoutes(server);
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as the tile and a link do. */
async function openScreen(app: RoutedHarness) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push('/m/wifi');
  });
  expect(await screen.findByTestId('wifi-screen')).toBeTruthy();
  expect(app.pathname()).toBe('/m/wifi');
}

describe('/m/wifi', () => {
  it('opens the screen from its route file and shows the code card and the devices', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(await screen.findByText('2 of 2 in use')).toBeTruthy();
    // Hidden when it opens.
    expect(screen.getByText('•'.repeat(10))).toBeTruthy();
  });

  it('shows the forbidden state on the route for a person without wifi.access, and asks the server for nothing', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: ['wifi.menu'], server, manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(server.requests('GET /wifi')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds wifi.menu, and the tile opens the screen', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByText('WiFi access'));

    expect(await screen.findByTestId('wifi-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/wifi');
  });

  it('has no tile for a person without wifi.menu', async () => {
    await renderApp({ session: 'employee', caps: ['wifi.access'], server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('WiFi access')).toBeNull();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await openScreen(app);
    await screen.findByTestId('wifi-code-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('wifi-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/wifi');
  });
});
