/**
 * The routes of the Profile module through the real app: the route files under src/app/m/profile, the boot gate, the navigator
 * and the Me tab filled by the module's manifest. It proves that each file is a route that renders its screen, that the Me tab
 * is the module's MeScreen, and that the name card and the Password row reach the full profile and the password screen and
 * come back.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, meFixture, renderApp } from '@/testing';

import { installProfileRoutes } from '../components/portal.testing';
import manifest from '../module';

async function start() {
  const server = createFakeServer();
  installProfileRoutes(server);
  const me = meFixture('employee');
  me.signin = { pin: 'active', passkeys: null, google: null, apple: null, prompt: null };
  const app = await renderApp({ session: me, server, manifests: [manifest] });
  await screen.findByTestId('tabs-layout');
  return { app, server };
}

async function push(href: string) {
  await act(async () => {
    router.push(href as never);
  });
}

beforeEach(() => {
  resetNetMonitor();
});

describe('the profile routes', () => {
  it('opens /m/profile from its route file and shows the full profile', async () => {
    const { app } = await start();
    await push('/m/profile');

    expect(await screen.findByTestId('profile-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/profile');
    expect(await screen.findByTestId('contact-card')).toBeTruthy();
  });

  it('opens /m/profile/password from its route file and shows the form', async () => {
    const { app } = await start();
    await push('/m/profile/password');

    expect(await screen.findByTestId('password-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/profile/password');
    expect(screen.getByTestId('current-password')).toBeTruthy();
  });

  it('fills the Me tab with the module, and its name card and rows open the screens and come back', async () => {
    const { app } = await start();
    await act(async () => {
      router.navigate('/(tabs)/me' as never);
    });
    expect(await screen.findByTestId('me-screen')).toBeTruthy();

    // The name card opens the full profile, and Back returns to the tab.
    await fireEvent.press(await screen.findByRole('button', { name: /Opens your full profile/ }));
    expect(await screen.findByTestId('profile-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/profile');
    await fireEvent.press(screen.getByRole('button', { name: 'Back to Me' }));
    expect(await screen.findByTestId('me-screen')).toBeTruthy();

    // The Password row opens the password screen.
    await fireEvent.press(await screen.findByTestId('signin-row-password'));
    expect(await screen.findByTestId('password-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/profile/password');
  });
});
