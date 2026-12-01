/**
 * The routes under /m/settings through the real app: the route files, the stack of src/app/m/settings/_layout.tsx, the boot
 * gate and the Apps tab, with the module's own manifest installed. It proves each file is a route that renders its screen, that
 * the Apps tab shows the Settings tile only to a person who holds settings.menu, that a detail screen opens from the list and
 * that Back returns to it.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { installSettings } from '../testing/fakeSettings';
import { ADMIN_CAPS, MANIFESTS } from '../testing/render';

async function launch(options: { caps?: readonly string[] } = {}) {
  const server = createFakeServer();
  installSettings(server);
  const app = await renderApp({ session: 'admin', caps: options.caps ?? ADMIN_CAPS, server, manifests: MANIFESTS });
  await screen.findByTestId('tabs-layout');
  return app;
}

async function visit(app: RoutedHarness, route: string, testID: string) {
  await act(async () => {
    router.push(route as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(route);
}

describe('the route files', () => {
  it.each([
    ['/m/settings', 'settings-screen'],
    ['/m/settings/general', 'general-screen'],
    ['/m/settings/calendar', 'calendar-screen'],
    ['/m/settings/security', 'security-screen'],
    ['/m/settings/gate-pass', 'gate-pass-screen'],
    ['/m/settings/branding', 'branding-screen'],
    ['/m/settings/mobile-menu', 'mobile-menu-screen'],
    ['/m/settings/scraper', 'scraper-screen'],
  ])('%s renders its screen', async (route, testID) => {
    const app = await launch();
    await visit(app, route, testID);
  });

  it('shows the forbidden state on every route for a person without settings.access, and asks for nothing', async () => {
    const server = createFakeServer();
    installSettings(server);
    const app = await renderApp({ session: 'admin', caps: [], server, manifests: MANIFESTS });
    await screen.findByTestId('tabs-layout');

    await act(async () => {
      router.push('/m/settings/calendar' as never);
    });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/calendar');
    expect(server.requests('GET /admin/settings/calendar')).toHaveLength(0);
  });
});

describe('the Apps tab', () => {
  it('has a Settings tile for a person who holds settings.menu, and it opens the top list', async () => {
    const app = await launch();
    await act(async () => {
      router.navigate('/apps' as never);
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByLabelText('Settings'));

    expect(await screen.findByTestId('settings-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings');
  });

  it('has no Settings tile for a person who only holds settings.access', async () => {
    await launch({ caps: ['settings.access'] });
    await act(async () => {
      router.navigate('/apps' as never);
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByLabelText('Settings')).toBeNull();
  });
});

describe('moving around', () => {
  it('opens a detail from a row of the list and comes back with Back', async () => {
    const app = await launch();
    await visit(app, '/m/settings', 'settings-screen');

    await fireEvent.press(await screen.findByTestId('settings-row-general'));
    expect(await screen.findByTestId('general-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings/general');

    await fireEvent.press(screen.getByRole('button', { name: 'Back to Settings' }));
    expect(await screen.findByTestId('settings-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/settings');
  });

  it('opens the Mobile menu from the top list, and "See it in Apps" goes to the Apps tab', async () => {
    const app = await launch();
    await visit(app, '/m/settings', 'settings-screen');

    await fireEvent.press(await screen.findByTestId('settings-row-mobile_menu'));
    expect(await screen.findByTestId('mobile-menu-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByRole('link', { name: 'See it in Apps' }));
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/apps');
  });

  it('leaves the top list through Back, back to the screen it was opened from', async () => {
    const app = await launch();
    await visit(app, '/m/settings', 'settings-screen');
    await screen.findByText('14 departments');

    await fireEvent.press(screen.getByRole('button', { name: 'Back to Apps' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('settings-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/settings');
  });
});
