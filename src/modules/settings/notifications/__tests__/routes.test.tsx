/**
 * The three routes of this task through the real app: the route files, the boot gate and the navigator.
 *
 *   /m/settings/notifications            needs settings.access
 *   /m/settings/notifications/gateway    needs settings.access
 *   /m/settings/email-authentication     needs settings.email_auth
 *
 * Each is a thin file under src/app/m/settings that renders a screen of this module; the Settings top list and its manifest
 * belong to another task, so the app is started without any manifest and the screens are reached by route, as the list does.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { ok, renderApp, type RoutedHarness } from '@/testing';

import { createMailPortal, EMAIL_AUTH_ACCESS } from '../../email/testing/portal';
import { SETTINGS_ACCESS, createPortal } from '../testing/portal';

beforeEach(() => resetNetMonitor());

/** One fake portal answers the notification routes (the shared helper) and the mail route (a fixed answer). */
async function start(caps: string[], url: string) {
  const notifications = createPortal();
  const mail = createMailPortal();
  notifications.server.get('/admin/settings/email-authentication', ok({ ...mail.state }));
  const app = await renderApp({ session: 'admin', caps, server: notifications.server });
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(url as never);
  });
  return { app, notifications };
}

async function go(app: RoutedHarness, url: string) {
  await act(async () => {
    router.push(url as never);
  });
  expect(app.pathname()).toBe(url);
}

describe('/m/settings/notifications', () => {
  it('opens the Notifications screen from its route file', async () => {
    const { app } = await start([SETTINGS_ACCESS], '/m/settings/notifications');

    expect(await screen.findByTestId('notifications-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/notifications');
    expect(await screen.findByTestId('wa-card')).toBeTruthy();
    expect(await screen.findByTestId('notif-email')).toBeTruthy();
  });

  it('shows "You don’t have access" without settings.access, and asks the server for nothing', async () => {
    const { notifications } = await start([], '/m/settings/notifications');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('wa-card')).toBeNull();
    expect(notifications.server.requests('/admin/notification-settings')).toHaveLength(0);
  });

  it('goes on to the gateway settings from the Tools row, and back', async () => {
    const { app } = await start([SETTINGS_ACCESS], '/m/settings/notifications');
    await fireEvent.press(await screen.findByTestId('notif-gateway-row'));

    expect(await screen.findByTestId('gateway-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/notifications/gateway');

    await fireEvent.press(screen.getByRole('button', { name: 'Back to Notifications' }));
    expect(await screen.findByTestId('notifications-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/notifications');
  });
});

describe('/m/settings/notifications/gateway', () => {
  it('opens the Gateway settings screen from its route file', async () => {
    const { app } = await start([SETTINGS_ACCESS], '/m/settings/notifications/gateway');

    expect(await screen.findByTestId('gateway-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/notifications/gateway');
    expect(await screen.findByTestId('gateway-api-key')).toBeTruthy();
  });

  it('shows "You don’t have access" without settings.access', async () => {
    await start([], '/m/settings/notifications/gateway');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('gateway-api-key')).toBeNull();
  });
});

describe('/m/settings/email-authentication', () => {
  it('opens the Email authentication screen from its route file with settings.email_auth', async () => {
    const { app } = await start([SETTINGS_ACCESS, EMAIL_AUTH_ACCESS], '/m/settings/email-authentication');

    expect(await screen.findByTestId('email-auth-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/email-authentication');
  });

  it('is closed to a person who has settings.access but not settings.email_auth', async () => {
    await start([SETTINGS_ACCESS], '/m/settings/email-authentication');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('mail-host')).toBeNull();
  });

  it('is not the same door as Notifications: settings.email_auth alone does not open Notifications', async () => {
    const { app } = await start([EMAIL_AUTH_ACCESS], '/m/settings/notifications');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/notifications');
    await go(app, '/m/settings/email-authentication');
    expect(await screen.findByTestId('email-auth-screen')).toBeTruthy();
  });
});
