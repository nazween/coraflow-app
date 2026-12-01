/**
 * The routes /m/accommodation and /m/accommodation/new through the real app: the route files, the boot gate and the navigator,
 * with the module's own manifest installed. They prove the files under src/app/m/accommodation are routes that render the
 * screens, that the Apps tab has a tile for a person who holds accommodation.menu, and that the Back button leaves.
 */
import { act, configure, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { accommodationPortal } from '../testing/portal';

const MANAGE = ['accommodation.access', 'accommodation.manage', 'accommodation.menu'];

beforeEach(() => {
  configure({ defaultIncludeHiddenElements: true });
});

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as the launcher does. */
async function openRoute(app: RoutedHarness, href: string, testID: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
}

describe('/m/accommodation', () => {
  it('opens the overview from its route file and lists the rooms of the first block', async () => {
    const portal = accommodationPortal();
    const app = await renderApp({ session: 'hrHod', caps: MANAGE, server: portal.server, manifests: [manifest] });
    await openRoute(app, '/m/accommodation', 'accommodation-screen');

    expect(await screen.findByTestId('accommodation-room-1')).toBeTruthy();
    expect(app.pathname()).toBe('/m/accommodation');
  });

  it('opens on the block the link names', async () => {
    const portal = accommodationPortal();
    const app = await renderApp({ session: 'hrHod', caps: MANAGE, server: portal.server, manifests: [manifest] });
    await openRoute(app, '/m/accommodation?block=B', 'accommodation-screen');

    expect(await screen.findByTestId('accommodation-room-4')).toBeTruthy();
  });

  it('shows the forbidden state on the route for a person without accommodation.access', async () => {
    const portal = accommodationPortal();
    const app = await renderApp({ session: 'employee', caps: [], server: portal.server, manifests: [manifest] });
    await openRoute(app, '/m/accommodation', 'accommodation-screen');

    expect(await screen.findByTestId('accommodation-forbidden')).toBeTruthy();
    expect(portal.server.requests('GET /accommodation')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds accommodation.menu', async () => {
    const portal = accommodationPortal();
    await renderApp({ session: 'hrHod', caps: MANAGE, server: portal.server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(await screen.findByText('Accommodation')).toBeTruthy();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const portal = accommodationPortal();
    const app = await renderApp({ session: 'hrHod', caps: MANAGE, server: portal.server, manifests: [manifest] });
    await openRoute(app, '/m/accommodation', 'accommodation-screen');
    await screen.findByTestId('accommodation-room-1');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).not.toBe('/m/accommodation');
  });
});

describe('/m/accommodation/new', () => {
  it('opens New room from its route file, on the block the link names', async () => {
    const portal = accommodationPortal();
    const app = await renderApp({ session: 'hrHod', caps: MANAGE, server: portal.server, manifests: [manifest] });
    await openRoute(app, '/m/accommodation/new?block=C', 'accommodation-new-screen');

    expect(app.pathname()).toBe('/m/accommodation/new');
    expect(screen.getByRole('radio', { name: 'Block C' }).props.accessibilityState).toMatchObject({ checked: true });
  });
});
