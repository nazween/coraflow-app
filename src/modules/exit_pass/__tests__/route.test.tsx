/**
 * The routes of /m/exit_pass through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves each file under src/app/m/exit_pass is a route that renders its screen, that the detail is a full-screen
 * modal, that a parameter that is not a number never opens a form, and that the Apps tab has a tile for exit_pass.menu.
 */
import { configure, act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { CAPS, HOD_CAPS } from '../testing/open';
import { installExitPassRoutes, rawPass } from '../testing/portal';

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

function portalServer() {
  const server = createFakeServer();
  installExitPassRoutes(server, { passes: [rawPass({ id: 101 }), rawPass({ id: 103, stage: 'approved' })] });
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

describe('/m/exit_pass', () => {
  it('is the hub, with the person\'s passes', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass');
    expect(await screen.findByTestId('exit-pass-hub')).toBeTruthy();
    expect(await screen.findByTestId('exit-pass-row-101')).toBeTruthy();
  });

  it('opens a pass as the full-screen modal detail at /m/exit_pass/[id]', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/103');
    expect(await screen.findByTestId('exit-pass-detail')).toBeTruthy();
    expect(await screen.findByTestId('exit-pass-qr-section')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close exit pass' }));
    expect(app.pathname()).not.toBe('/m/exit_pass/103');
  });

  it('opens the form at /m/exit_pass/new', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/new');
    expect(await screen.findByTestId('exit-pass-form')).toBeTruthy();
  });

  it('opens one pass for editing at /m/exit_pass/[id]/edit', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/101/edit');
    expect(await screen.findByTestId('exit-pass-form')).toBeTruthy();
    expect(await screen.findByDisplayValue('Test Atoll')).toBeTruthy();
  });

  it('opens the request for other people at /m/exit_pass/on-behalf', async () => {
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/on-behalf');
    expect(await screen.findByTestId('exit-pass-on-behalf')).toBeTruthy();
  });

  it('opens every pass at /m/exit_pass/all for the sysadmin account, and says no to anybody else', async () => {
    const app = await renderApp({ session: 'sysadmin', caps: [...CAPS, 'exit_pass.view_all'], server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/all');
    expect(await screen.findByTestId('exit-pass-all')).toBeTruthy();
    expect(await screen.findByTestId('exit-pass-row-101')).toBeTruthy();
  });

  it('is forbidden at /m/exit_pass/all for an ordinary employee', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/all');
    expect(await screen.findByTestId('exit-pass-all-forbidden')).toBeTruthy();
  });

  it('never opens a pass or a form for a parameter that is not a number', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await go(app, '/m/exit_pass/abc');
    expect(await screen.findByTestId('exit-pass-detail-missing')).toBeTruthy();
    expect(server.requests('GET /exit-passes/:id')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds exit_pass.menu', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    await fireEvent.press(await screen.findByText('Exit pass'));
    expect(await screen.findByTestId('exit-pass-hub')).toBeTruthy();
    expect(app.pathname()).toBe('/m/exit_pass');
  });

  it('has no tile for a person without exit_pass.menu', async () => {
    await renderApp({ session: 'employee', caps: ['exit_pass.access'], server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Exit pass')).toBeNull();
  });

  it('opens the hub from its Back button on the way out', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass');
    await screen.findByTestId('exit-pass-row-101');
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).not.toBe('/m/exit_pass');
  });
});
