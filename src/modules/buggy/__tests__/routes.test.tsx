/**
 * The routes of /m/buggy through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves each file under src/app/m/buggy is a route that renders its screen, that the status parameter opens the
 * matching chip, that a parameter that is not a number never opens a request, that the Apps tab has a tile for buggy.menu, and that
 * the Inbox tab hosts the module's section under its own title and count.
 */
import { act, configure, fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, ok, page, renderApp, type RoutedHarness } from '@/testing';
import notification from '@/modules/notification/module';

import { CAPS, MANAGER_CAPS, REQUESTER_CAPS, TEST_MANIFEST as manifest } from '../testing/open';
import { installBuggyRoutes, rawRequest } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

function portalServer(manager = false) {
  const server = createFakeServer();
  installBuggyRoutes(server, {
    manager,
    requests: [
      rawRequest({ id: 801, status: 'pending', reason: 'Route test pending request' }),
      rawRequest({ id: 802, status: 'in_progress', reason: 'Route test working request' }),
    ],
  });
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a tile and a link do. */
async function go(app: RoutedHarness, href: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(app.pathname()).toBe(href.split('?')[0]);
}

describe('/m/buggy', () => {
  it('is the list of requests', async () => {
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/buggy');
    expect(await screen.findByTestId('buggy-screen')).toBeTruthy();
    expect(await screen.findByTestId('buggy-row-801')).toBeTruthy();
    expect(screen.getByTestId('buggy-row-802')).toBeTruthy();
  });

  it('opens on the chip the status parameter names', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server, manifests: [manifest] });
    await go(app, '/m/buggy?status=in_progress');
    expect(await screen.findByTestId('buggy-row-802')).toBeTruthy();
    expect(screen.queryByTestId('buggy-row-801')).toBeNull();
    const chip = within(screen.getByTestId('buggy-chips')).getByRole('radio', { name: /^In progress/ });
    expect(chip.props.accessibilityState).toMatchObject({ checked: true });
    expect(server.requests('GET /buggy-requests').some((request) => request.query.status === 'in_progress')).toBe(true);
  });

  it('opens on All for a status it does not know', async () => {
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/buggy?status=nonsense');
    expect(await screen.findByTestId('buggy-row-801')).toBeTruthy();
    expect(screen.getByTestId('buggy-row-802')).toBeTruthy();
  });

  it('opens a request from its row, to /m/buggy/[id]', async () => {
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/buggy');
    await fireEvent.press(await screen.findByTestId('buggy-row-801'));
    expect(await screen.findByTestId('buggy-detail')).toBeTruthy();
    expect(app.pathname()).toBe('/m/buggy/801');
  });

  it('goes back to the Home tab from its Back button', async () => {
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/buggy');
    await screen.findByTestId('buggy-row-801');
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).not.toBe('/m/buggy');
  });
});

describe('/m/buggy/new', () => {
  it('is the new request form', async () => {
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/buggy/new');
    expect(await screen.findByTestId('buggy-form')).toBeTruthy();
  });

  it('is forbidden for a person who may not ask', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/buggy/new');
    expect(await screen.findByTestId('buggy-form-forbidden')).toBeTruthy();
  });

  it('is not taken for a request id: "new" is its own route', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server, manifests: [manifest] });
    await go(app, '/m/buggy/new');
    await screen.findByTestId('buggy-form');
    expect(server.requests('GET /buggy-requests/:id')).toHaveLength(0);
  });
});

describe('/m/buggy/[id]', () => {
  it('is the request, as the full-screen detail, with its Close button', async () => {
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/buggy/801');
    expect(await screen.findByTestId('buggy-detail')).toBeTruthy();
    expect(await screen.findByText('Route test pending request')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close request' }));
    expect(app.pathname()).not.toBe('/m/buggy/801');
  });

  it('never opens a request for a parameter that is not a number', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server, manifests: [manifest] });
    await go(app, '/m/buggy/abc');
    expect(await screen.findByTestId('buggy-detail-missing')).toBeTruthy();
    expect(server.requests('GET /buggy-requests/:id')).toHaveLength(0);
  });
});

describe('the launcher', () => {
  it('has a tile in the Apps tab for a person who holds buggy.menu', async () => {
    const app = await renderApp({ session: 'employee', caps: REQUESTER_CAPS, server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    await fireEvent.press(await screen.findByText('Buggy'));
    expect(await screen.findByTestId('buggy-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/buggy');
  });

  it('has no tile for a person without buggy.menu', async () => {
    await renderApp({ session: 'employee', caps: ['buggy.access'], server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Buggy')).toBeNull();
  });
});

describe('the Inbox tab', () => {
  async function inbox(caps: string[], counts: Record<string, number>, manager: boolean) {
    const server = portalServer(manager);
    server.get('/inbox/counts', ok({ counts, badge: Object.values(counts).reduce((sum, n) => sum + n, 0), rows: [] }));
    server.get('/notifications', page([]));
    await renderApp({ session: 'employee', caps, server, manifests: [manifest, notification] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/(tabs)/inbox' as never);
    });
    return server;
  }

  it('hosts the section for a manager, under its title and its count, with the first rows', async () => {
    await inbox([...MANAGER_CAPS, 'notification.access', 'notification.menu'], { 'buggy.pending': 3 }, true);
    const section = await screen.findByTestId('inbox-section-buggy');
    expect(within(section).getByText('Buggy requests')).toBeTruthy();
    expect(within(section).getByText('3')).toBeTruthy();
    expect(await within(section).findByText('Route test pending request')).toBeTruthy();
    expect(within(section).queryByText('Route test working request')).toBeNull();
  });

  it('has no section for a person who does not work the queue', async () => {
    await inbox([...REQUESTER_CAPS, 'notification.access', 'notification.menu'], { 'buggy.pending': 0 }, false);
    await screen.findByTestId('inbox-screen');
    expect(screen.queryByTestId('inbox-section-buggy')).toBeNull();
  });
});
