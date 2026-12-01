/**
 * The route /m/guest_id_devices through the real app: the route file, the boot gate and the navigator, with the module's own
 * manifest installed. It proves that the file under src/app/m/guest_id_devices is a route that renders the screen, that the Apps tab
 * has its tile, and that the Back button leaves it. (The row of the Guest ID entry screen that reaches it is tested with that module.)
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { device, installDeviceRoutes } from '../testing/portal';

const CAPS = ['guest_id_devices.access', 'guest_id_devices.menu'];

beforeEach(() => resetNetMonitor());

function portal() {
  const server = createFakeServer();
  installDeviceRoutes(server, [device(1), device(2, { status: 'approved' })]);
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a link or a push does. */
async function openScreen(app: RoutedHarness) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push('/m/guest_id_devices');
  });
  expect(await screen.findByTestId('guest-devices-screen')).toBeTruthy();
  expect(app.pathname()).toBe('/m/guest_id_devices');
}

describe('/m/guest_id_devices', () => {
  it('opens the screen from its route file and lists the phones', async () => {
    const app = await renderApp({ session: 'admin', caps: CAPS, server: portal(), manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByText('Test Phone 1')).toBeTruthy();
    expect(screen.getByText('Test Phone 2')).toBeTruthy();
  });

  it('shows the no-access card on the route for a person without guest_id_devices.access, and asks for nothing', async () => {
    const server = portal();
    const app = await renderApp({ session: 'employee', caps: ['guest_id.access'], server, manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByTestId('guest-devices-forbidden')).toBeTruthy();
    expect(server.requests('GET /admin/guest-id/devices')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for guest_id_devices.menu', async () => {
    await renderApp({ session: 'admin', caps: CAPS, server: portal(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.getByText('Guest ID devices')).toBeTruthy();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await renderApp({ session: 'admin', caps: CAPS, server: portal(), manifests: [manifest] });
    await openScreen(app);
    await screen.findByText('Test Phone 1');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('guest-devices-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/guest_id_devices');
  });
});
