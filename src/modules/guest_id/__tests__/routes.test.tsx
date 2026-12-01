/**
 * The routes of /m/guest_id through the real app: the route files, the boot gate and the navigator, with the module's own
 * manifest installed. It proves that each file under src/app/m/guest_id is a route that renders its screen, that "Register
 * again" reaches the registration route and comes back to the entry screen, and that the Apps tab shows the module's tile only
 * with guest_id.menu.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { secure } from '@/lib/storage';
import { createFakeServer, ok, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { CODE, SECRET, guestIdRequests, installGuestIdRoutes, type GuestPortal } from '../testing/portal';

const CAPS = ['guest_id.access', 'guest_id.menu'];

async function start(overrides: Partial<GuestPortal> = {}, caps: string[] = CAPS) {
  const server = createFakeServer();
  const portal = installGuestIdRoutes(server, overrides);
  if (portal.status !== 'none') await secure.set('guestIdDevice.TEST0001', SECRET);
  const app = await renderApp({ session: 'admin', caps, server, manifests: [manifest] });
  return { app, server, portal };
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

describe('/m/guest_id', () => {
  it('opens the entry screen from its route file, and shows the guests for an approved phone', async () => {
    const { app } = await start({ status: 'approved' });
    await openRoute(app, '/m/guest_id', 'guest-id-guests-screen');

    expect(await screen.findByTestId('guest-row-room:101')).toBeTruthy();
  });

  it('opens the registration route, which shows the form even for a phone with a registration', async () => {
    const { app } = await start({ status: 'revoked' });
    await openRoute(app, '/m/guest_id/register', 'guest-id-register-screen');

    expect(await screen.findByText('Register this phone')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeTruthy();
  });

  it('says "not available on a shared phone" on the registration route of a shared phone, and calls nothing', async () => {
    const server = createFakeServer();
    const portal = installGuestIdRoutes(server, { status: 'none' });
    const app = await renderApp({ session: 'admin', caps: CAPS, server, manifests: [manifest], shared: true });
    await openRoute(app, '/m/guest_id/register', 'guest-id-shared-screen');

    expect(screen.getByText('Guest ID is not available on a shared phone')).toBeTruthy();
    expect(screen.queryByText('Register this phone')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(guestIdRequests(server)).toHaveLength(0);
    expect(portal.registered).toBe(0);
  });

  it('shows the no-access card on the registration route without guest_id.access, and calls nothing', async () => {
    const { app, server } = await start({ status: 'none' }, ['employee.access']);
    await openRoute(app, '/m/guest_id/register', 'guest-id-forbidden-screen');

    expect(screen.getByTestId('guest-id-forbidden')).toBeTruthy();
    expect(screen.queryByText('Register this phone')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(guestIdRequests(server)).toHaveLength(0);
  });

  it('sends an approved phone from the registration route to the entry screen, so its secret is kept', async () => {
    const { app } = await start({ status: 'approved' });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.push('/m/guest_id/register' as never);
    });

    expect(await screen.findByTestId('guest-id-guests-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/guest_id');
    expect(screen.queryByText('Register this phone')).toBeNull();
    expect(await secure.get('guestIdDevice.TEST0001')).toBe(SECRET);
  });

  it('goes from Refused through Register again, a new code, and back to Waiting', async () => {
    const { app, portal, server } = await start({ status: 'revoked' });
    await openRoute(app, '/m/guest_id', 'guest-id-refused-screen');

    await fireEvent.press(screen.getByRole('button', { name: 'Register again' }));
    expect(await screen.findByTestId('guest-id-register-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/guest_id/register');

    await screen.findByDisplayValue('Mock Phone');
    await fireEvent.press(screen.getByTestId('guest-id-consent-check'));
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    await screen.findByText('Check your email');
    expect(portal.registered).toBe(1);

    await fireEvent.changeText(screen.getByTestId('guest-id-code'), CODE);

    // The registration route closes and the entry screen underneath now says the phone waits for an Admin.
    expect(await screen.findByTestId('guest-id-waiting-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/guest_id');
    expect(server.requests('POST /guest-id/devices/verify')).toHaveLength(1);
  });

  it('reaches the Admin list of phones by route from the row "Devices waiting for approval"', async () => {
    const server = createFakeServer();
    installGuestIdRoutes(server, { status: 'none' });
    // The other module is reached by route only: this screen only needs its endpoint to answer.
    server.get('/admin/guest-id/devices', ok([]));
    const app = await renderApp({ session: 'admin', caps: [...CAPS, 'guest_id_devices.access'], server, manifests: [manifest] });
    await openRoute(app, '/m/guest_id', 'guest-id-register-screen');

    await fireEvent.press(await screen.findByTestId('guest-id-devices-row'));

    expect(await screen.findByTestId('guest-devices-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/guest_id_devices');
  });

  it('leaves through the Back button', async () => {
    const { app } = await start({ status: 'approved' });
    await openRoute(app, '/m/guest_id', 'guest-id-guests-screen');
    await screen.findByTestId('guest-row-room:101');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('guest-id-guests-screen')).toBeNull();
  });

  it('has a tile in the Apps tab for guest_id.menu and none without it', async () => {
    await start({ status: 'approved' });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.getByText('Guest ID')).toBeTruthy();
  });

  it('has no tile without guest_id.menu', async () => {
    await start({ status: 'approved' }, ['guest_id.access']);
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Guest ID')).toBeNull();
  });
});
