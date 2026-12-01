/**
 * The routes of the transport module through the real app: the route files under src/app/m/transport, the boot gate and the
 * navigator, with the module's own manifest installed. They prove that the files are routes that render the screens, that what a
 * link names (a month, a day, a trip) reaches the screen, that the Apps tab has a tile for a person who holds transport.menu, and
 * that Back leaves.
 */
import { act, configure, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { pinToday, unpinToday } from '../testing/clock';
import { CAPS, TEST_MANIFEST } from '../testing/open';
import { MONTH, PREVIOUS, createPortal, installTransportRoutes } from '../testing/portal';

configure({ asyncUtilTimeout: 8000, defaultIncludeHiddenElements: true });

beforeEach(() => {
  pinToday();
});
afterEach(() => {
  unpinToday();
});

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as the launcher does. */
async function openRoute(href: string, testID: string, caps: readonly string[] = CAPS, session: 'admin' | 'employee' = 'admin'): Promise<RoutedHarness> {
  const server = createFakeServer();
  installTransportRoutes(server, createPortal());
  const app = await renderApp({ session, caps, server, manifests: [TEST_MANIFEST] });
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  return app;
}

describe('/m/transport', () => {
  it('opens the log from its route file, on the running month', async () => {
    const app = await openRoute('/m/transport', 'transport-home');
    expect(await screen.findByTestId('transport-trip-502')).toBeTruthy();
    expect(app.pathname()).toBe('/m/transport');
  });

  it('opens on the month a link names', async () => {
    await openRoute(`/m/transport?month=${PREVIOUS}`, 'transport-home');
    expect(await screen.findByTestId('transport-trip-400')).toBeTruthy();
    expect(screen.getByText('October 2026')).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-502')).toBeNull();
  });

  it('shows the forbidden state on the route for a person without transport.access', async () => {
    const app = await openRoute('/m/transport', 'transport-home', [], 'employee');
    expect(await screen.findByTestId('transport-forbidden')).toBeTruthy();
    expect(app.server.requests('GET /transport/trips')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds transport.menu', async () => {
    const server = createFakeServer();
    installTransportRoutes(server, createPortal());
    await renderApp({ session: 'admin', caps: CAPS, server, manifests: [TEST_MANIFEST] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps' as never);
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(await screen.findByText('Transport')).toBeTruthy();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await openRoute('/m/transport', 'transport-home');
    await screen.findByTestId('transport-trip-502');
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).not.toBe('/m/transport');
  });
});

describe('the other routes', () => {
  it('/m/transport/trip/new opens the form on the day and the month the link names', async () => {
    const app = await openRoute(`/m/transport/trip/new?date=2026-11-20&month=${MONTH}`, 'transport-trip-screen');
    expect(app.pathname()).toBe('/m/transport/trip/new');
    expect(await screen.findByTestId('transport-trip-route')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-date-box').props.accessibilityLabel).toBe('Date, Fri 20 Nov 2026');
  });

  it('/m/transport/trip/[id] opens the trip the link names, to change or delete it', async () => {
    const app = await openRoute(`/m/transport/trip/501?month=${MONTH}`, 'transport-trip-screen');
    expect(app.pathname()).toBe('/m/transport/trip/501');
    expect(await screen.findByTestId('transport-trip-route')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-route').props.value).toBe('Resort to airport');
    expect(screen.getByRole('button', { name: 'Delete trip' })).toBeTruthy();
  });

  it('/m/transport/report opens the report of the month the link names, with its export', async () => {
    const app = await openRoute(`/m/transport/report?month=${PREVIOUS}`, 'transport-report');
    expect(app.pathname()).toBe('/m/transport/report');
    expect(await screen.findByTestId('transport-report-departments-chart')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export to Excel' })).toBeTruthy();
    expect(app.server.requests('GET /transport/report')[0].query).toEqual({ month: PREVIOUS });
  });

  it('/m/transport/settings opens the settings', async () => {
    const app = await openRoute('/m/transport/settings', 'transport-settings');
    expect(app.pathname()).toBe('/m/transport/settings');
    expect(await screen.findByTestId('transport-settings-price')).toBeTruthy();
    expect(screen.getByTestId('transport-settings-price').props.value).toBe('1.5');
  });
});
