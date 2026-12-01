/**
 * The routes /m/signin_admin and /m/signin_admin/<id> through the real app: the route files, the boot gate and the
 * navigator, with the module's own manifest installed. They prove that the files under src/app/m/signin_admin are routes
 * that render the screens, that the index page explains where the screen is opened from, that the Apps tab has no tile
 * for the module, and that Back leaves.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { conflict, createFakeServer, forbidden, ok, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';

const ACCESS = ['signin_admin.access'];

const STATE = {
  pin: { status: 'on', set_at: '2026-11-20T15:00:00+05:00', devices: 1 },
  can_use_pin: true,
  can_use_passkey: true,
  passkeys: [],
  google: { connected: false, email: null },
  apple: { connected: false, email: null },
};

function server() {
  const fake = createFakeServer();
  fake.get('/admin/signin-methods/:id', ok(STATE));
  fake.post('/admin/signin-methods/:id/pin/reset', conflict('no_pin', 'This person has no PIN.'), { idempotency: 'required' });
  return fake;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as the employee profile does. */
async function openRoute(app: RoutedHarness, href: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(app.pathname()).toBe(href);
}

describe('/m/signin_admin/<id>', () => {
  it('opens the screen from its route file and shows the three cards', async () => {
    const fake = server();
    const app = await renderApp({ session: 'sysadmin', caps: ACCESS, server: fake, manifests: [manifest] });
    await openRoute(app, '/m/signin_admin/12');

    expect(await screen.findByTestId('signin-admin-screen')).toBeTruthy();
    expect(await screen.findByTestId('signin-pin-card')).toBeTruthy();
    expect(screen.getByTestId('signin-passkeys-card')).toBeTruthy();
    expect(screen.getByTestId('signin-social-card')).toBeTruthy();
    expect(fake.requests('GET /admin/signin-methods/:id')[0].path).toBe('/admin/signin-methods/12');
  });

  it('shows the "no access" card for an Admin who does not hold signin_admin.access, and asks for nothing', async () => {
    const fake = server();
    const app = await renderApp({ session: 'admin', caps: ['employee.access'], server: fake, manifests: [manifest] });
    await openRoute(app, '/m/signin_admin/12');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(fake.requests('GET /admin/signin-methods/:id')).toHaveLength(0);
  });

  it('shows the same card when the server says 403', async () => {
    const fake = server();
    fake.get('/admin/signin-methods/:id', forbidden());
    const app = await renderApp({ session: 'admin', caps: ACCESS, server: fake, manifests: [manifest] });
    await openRoute(app, '/m/signin_admin/12');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
  });

  it('shows the server sentence when a refused write meets a 409, through the real app', async () => {
    const fake = server();
    const app = await renderApp({ session: 'sysadmin', caps: ACCESS, server: fake, manifests: [manifest] });
    await openRoute(app, '/m/signin_admin/12');

    await fireEvent.press(await screen.findByTestId('signin-pin-reset'));
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));

    expect(await screen.findByText('This person has no PIN.')).toBeTruthy();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await renderApp({ session: 'sysadmin', caps: ACCESS, server: server(), manifests: [manifest] });
    await openRoute(app, '/m/signin_admin/12');
    await screen.findByTestId('signin-pin-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('signin-admin-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/signin_admin/12');
  });
});

describe('/m/signin_admin', () => {
  it('explains that the screen is opened from an employee profile', async () => {
    const app = await renderApp({ session: 'sysadmin', caps: ACCESS, server: server(), manifests: [manifest] });
    await openRoute(app, '/m/signin_admin');

    expect(await screen.findByTestId('signin-admin-index')).toBeTruthy();
    expect(screen.getByText('Open it from a profile')).toBeTruthy();
    expect(screen.getByText(/opened from an employee's profile/)).toBeTruthy();
    // Nothing on this page asks the server for a person.
    expect(screen.queryByTestId('signin-pin-card')).toBeNull();
  });

  it('offers the way to Employees only to a person who may open it, by route string', async () => {
    const push = jest.spyOn(router, 'push');
    const fake = server();
    const app = await renderApp({ session: 'sysadmin', caps: [...ACCESS, 'employee.access'], server: fake, manifests: [manifest] });
    await openRoute(app, '/m/signin_admin');
    push.mockClear();
    push.mockImplementation(() => undefined);

    await fireEvent.press(await screen.findByRole('button', { name: 'Go to employees' }));

    expect(push).toHaveBeenCalledWith('/m/employee');
    push.mockRestore();
  });

  it('has no "Go to employees" button without employee.access', async () => {
    const app = await renderApp({ session: 'sysadmin', caps: ACCESS, server: server(), manifests: [manifest] });
    await openRoute(app, '/m/signin_admin');

    expect(await screen.findByTestId('signin-admin-index')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Go to employees' })).toBeNull();
  });

  it('shows the "no access" card for a person without signin_admin.access', async () => {
    const app = await renderApp({ session: 'admin', caps: ['employee.access'], server: server(), manifests: [manifest] });
    await openRoute(app, '/m/signin_admin');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('signin-admin-index')).toBeNull();
  });
});

describe('the launcher', () => {
  it('has no tile in the Apps tab, even for the sysadmin account', async () => {
    await renderApp({ session: 'sysadmin', caps: ACCESS, server: server(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Sign-in methods')).toBeNull();
  });
});
