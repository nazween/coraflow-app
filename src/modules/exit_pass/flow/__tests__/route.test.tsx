/**
 * The four routes of part 2 through the real app: the route files, the boot gate and the navigator, with the module's manifest
 * installed. Each is a route that renders its screen, and none of them is read as the id of a pass (`/m/exit_pass/pending` is a
 * static route, `/m/exit_pass/[id]` is not).
 */
import { configure, act, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import manifest from '../../module';
import { HOD_CAPS } from '../../testing/open';
import { resetDecisions } from '../decisions';
import { resetFlowOutboxState } from '../outbox';
import { installFlowRoutes, pendingPass, readyPass } from '../testing/portal';
import { installExitPassRoutes } from '../../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
  resetFlowOutboxState();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const GATE_CAPS = ['exit_pass.access', 'exit_pass.menu', 'exit_pass.security'];

function portalServer() {
  const server = createFakeServer();
  // Part 2's routes first: `GET /exit-passes/:id` of part 1 would answer `approvals` and `security` as pass ids.
  const flow = installFlowRoutes(server, {
    // What `GET /exit-passes/{id}` of part 1's stand-in knows.
    passes: [pendingPass(101), readyPass(201)],
    pending: [pendingPass(101)],
    gate: [readyPass(201)],
    today: [readyPass(201)],
    departments: ['Test Kitchen'],
  });
  installExitPassRoutes(server, { passes: flow.passes });
  return server;
}

/** The app opens on the Home tab; the screen is pushed on top, as a tile, a link and a push do. */
async function go(app: RoutedHarness, href: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(app.pathname()).toBe(href);
}

describe('the routes of part 2', () => {
  it('/m/exit_pass/pending is the approvals', async () => {
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/pending');
    expect(await screen.findByTestId('exit-pass-approvals')).toBeTruthy();
    expect(await screen.findByTestId('exit-pass-approval-101')).toBeTruthy();
    // It is not the detail of a pass called "pending".
    expect(screen.queryByTestId('exit-pass-detail')).toBeNull();
  });

  it('/m/exit_pass/security-check is the gate hub', async () => {
    const app = await renderApp({ session: 'security', caps: GATE_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/security-check');
    expect(await screen.findByTestId('exit-pass-gate')).toBeTruthy();
    expect(await screen.findByTestId('exit-pass-gate-row-201')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-scan')).toBeTruthy();
  });

  it('/m/exit_pass/security-check/scan is the scanner', async () => {
    const app = await renderApp({ session: 'security', caps: GATE_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/security-check/scan');
    expect(await screen.findByTestId('exit-pass-scan-screen')).toBeTruthy();
    expect(await screen.findByTestId('exit-pass-scanner')).toBeTruthy();
  });

  it('/m/exit_pass/departures is Today', async () => {
    const app = await renderApp({ session: 'security', caps: GATE_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/departures');
    expect(await screen.findByTestId('exit-pass-today')).toBeTruthy();
    expect(await screen.findByTestId('exit-pass-today-row-201')).toBeTruthy();
  });

  it('still opens a pass at /m/exit_pass/[id], with the approver\'s footer', async () => {
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/exit_pass/101');
    expect(await screen.findByTestId('exit-pass-detail')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Approve exit pass' })).toBeTruthy();
  });
});
