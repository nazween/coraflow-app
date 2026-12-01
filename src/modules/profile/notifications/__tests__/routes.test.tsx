/**
 * The route of "Notifications & sounds" through the real app: the route file under src/app/m/profile, the boot gate and the
 * navigator, and the row on the Me tab that opens it and comes back.
 */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, meFixture, renderApp, renderWithApp } from '@/testing';

import { installProfileRoutes } from '../../components/portal.testing';
import manifest from '../../module';
import { MeScreen, NOTIFICATIONS_ROUTE } from '../../screens/MeScreen';
import { installPushPrefsRoutes } from '../testing/portal';

async function start() {
  const server = createFakeServer();
  installProfileRoutes(server);
  const portal = installPushPrefsRoutes(server);
  const me = meFixture('employee');
  me.signin = { pin: 'active', passkeys: null, google: null, apple: null, prompt: null };
  const app = await renderApp({ session: me, server, manifests: [manifest] });
  await screen.findByTestId('tabs-layout');
  return { app, server, portal };
}

beforeEach(() => {
  resetNetMonitor();
});

describe('the Me tab row', () => {
  it('is in the Notifications card, after the channel, and opens /m/profile/notifications', async () => {
    const server = createFakeServer();
    installProfileRoutes(server);
    const app = await renderWithApp(<MeScreen />, { session: 'employee', server, manifests: [manifest] });

    const row = within(await screen.findByTestId('notifications-sounds-row'));
    expect(row.getByText('Notifications & sounds')).toBeTruthy();
    expect(row.getByText('Mute a kind of notification, or the sound')).toBeTruthy();
    // It sits under the notification channel, in the same card.
    expect(await screen.findByRole('radio', { name: 'WhatsApp', checked: true })).toBeTruthy();

    const button = screen.getByTestId('notifications-sounds-row');
    expect(button.props.accessibilityRole).toBe('button');
    await fireEvent.press(button);
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/profile/notifications');
    expect(NOTIFICATIONS_ROUTE).toBe('/m/profile/notifications');
  });

  it('is there for a shared account too: every account has its own settings', async () => {
    const server = createFakeServer();
    installProfileRoutes(server);
    await renderWithApp(<MeScreen />, { session: 'security', server, manifests: [manifest] });

    expect(await screen.findByTestId('notifications-sounds-row')).toBeTruthy();
  });
});

describe('the route', () => {
  it('opens /m/profile/notifications from its route file and shows the settings', async () => {
    const { app } = await start();
    await act(async () => {
      router.push('/m/profile/notifications' as never);
    });

    expect(await screen.findByTestId('my-notifications-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/profile/notifications');
    expect(await screen.findByTestId('category-tasks')).toBeTruthy();
    expect(screen.getByTestId('chime-toggle')).toBeTruthy();
  });

  it('is reached from the Me tab row, and Back returns to the tab', async () => {
    const { app } = await start();
    await act(async () => {
      router.navigate('/(tabs)/me' as never);
    });
    expect(await screen.findByTestId('me-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByTestId('notifications-sounds-row'));
    expect(await screen.findByTestId('my-notifications-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/profile/notifications');

    await fireEvent.press(screen.getByRole('button', { name: 'Back to Me' }));
    expect(await screen.findByTestId('me-screen')).toBeTruthy();
  });
});
