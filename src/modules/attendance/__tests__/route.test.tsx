/**
 * The routes of /m/attendance through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves each file under src/app/m/attendance is a route that renders its screen, that a parameter that is not a number is
 * never read as a sheet, and that the Apps tab has a tile for attendance.menu.
 */
import { configure, act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { CAPS } from '../sheets/testing/open';
import { installAttendanceRoutes, rawList, rawSummary } from '../sheets/testing/portal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@/features/opskit', () => require('../sheets/testing/fakePad').withFakePad());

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
  installAttendanceRoutes(server, { list: rawList({ mine: [rawSummary({ id: 301 })] }) });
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

describe('/m/attendance', () => {
  it('is the hub, with the person\'s sheets', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/attendance');
    expect(await screen.findByTestId('attendance-screen')).toBeTruthy();
    expect(await screen.findByTestId('attendance-sheet-301')).toBeTruthy();
  });

  it('opens a sheet at /m/attendance/[id]', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/attendance/301');
    expect(await screen.findByTestId('attendance-sheet-header')).toBeTruthy();
    expect(await screen.findByTestId('attendance-days')).toBeTruthy();
  });

  it('opens the new-sheet screen at /m/attendance/new, not as a sheet called "new"', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await go(app, '/m/attendance/new');
    expect(await screen.findByTestId('attendance-new-periods')).toBeTruthy();
    // It asked for the periods on offer; it never asked for a sheet with the id "new".
    expect(server.requests('GET /attendance-sheets/new').length).toBeGreaterThan(0);
    expect(server.requests('GET /attendance-sheets/:id').filter((request) => request.path !== '/attendance-sheets/new')).toHaveLength(0);
  });

  it('never opens a sheet for a parameter that is not a number', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await go(app, '/m/attendance/abc');
    expect(await screen.findByTestId('attendance-sheet-missing')).toBeTruthy();
    expect(server.requests('GET /attendance-sheets/:id').filter((request) => request.path !== '/attendance-sheets/new')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds attendance.menu', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    await fireEvent.press(await screen.findByText('Attendance'));
    expect(await screen.findByTestId('attendance-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/attendance');
  });

  it('has no tile for a person without attendance.menu', async () => {
    await renderApp({ session: 'employee', caps: ['attendance.access'], server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Attendance')).toBeNull();
  });

  it('goes back to the hub from a sheet\'s Back button', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/attendance');
    await fireEvent.press(await screen.findByTestId('attendance-sheet-301'));
    await screen.findByTestId('attendance-sheet-header');
    expect(app.pathname()).toBe('/m/attendance/301');
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('attendance-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/attendance');
  });
});
