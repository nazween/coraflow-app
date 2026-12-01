/**
 * The routes of /m/audit through the real app: the route files, the boot gate and the navigator, with the module's own manifest installed. It
 * proves each file under src/app/m/audit is a route that renders its screen, that the filters of a link reach the list, and that the Apps tab
 * has a tile for audit.menu (and none without it).
 */
import { act, configure, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import homeManifest from '@/modules/home/module';
import { createFakeServer, ok, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { INSPECTOR_CAPS } from '../core/testing/open';
import { installAuditRoutes, rawInspection } from '../core/testing/portal';

configure({ asyncUtilTimeout: 15000 });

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
  installAuditRoutes(server, {
    inspections: [
      rawInspection(1, { template_name: 'Manager on Duty' }),
      rawInspection(2, { template_name: 'Snagging', status: 'completed', score: 90, completed_at: '2026-11-21 11:00:00', started_at: '2026-11-21 10:00:00' }),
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

describe('/m/audit', () => {
  it('is the audit home', async () => {
    const app = await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/audit');
    expect(await screen.findByTestId('audit-home')).toBeTruthy();
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
  });

  it('opens on the template family a link names', async () => {
    const app = await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/audit?tab=snagging');
    expect(await screen.findByTestId('audit-inspection-2')).toBeTruthy();
    expect(screen.queryByTestId('audit-inspection-1')).toBeNull();
  });

  it('is the inspections list at /m/audit/inspections, filtered by the status and the template of a link', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server, manifests: [manifest] });
    await go(app, '/m/audit/inspections?status=completed&template=Snagging');
    expect(await screen.findByTestId('audit-inspections')).toBeTruthy();
    expect(await screen.findByTestId('audit-inspection-2')).toBeTruthy();
    expect(screen.queryByTestId('audit-inspection-1')).toBeNull();
    const calls = server.requests('GET /audit/read/get_inspections');
    expect(calls[calls.length - 1].query).toMatchObject({ status: 'completed', template_name: 'Snagging' });
  });

  it('is the search at /m/audit/search', async () => {
    const app = await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/audit/search');
    expect(await screen.findByTestId('audit-search')).toBeTruthy();
    expect(screen.getByTestId('audit-search-field')).toBeTruthy();
  });

  it('goes back from the inspections list to where it came from', async () => {
    const app = await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/audit');
    await screen.findByTestId('audit-home');
    await act(async () => {
      router.push('/m/audit/inspections' as never);
    });
    expect(await screen.findByTestId('audit-inspections')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(app.pathname()).toBe('/m/audit');
  });

  it('shows the forbidden state, and reads nothing, for a person without audit.access', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: ['audit.menu'], server, manifests: [manifest] });
    await go(app, '/m/audit');
    expect(await screen.findByTestId('audit-home-forbidden')).toBeTruthy();
    expect(server.requests('GET /audit/read/dashboard_stats')).toHaveLength(0);
  });
});

describe('the Apps tab', () => {
  it('has a CoraAudit tile for a person who holds audit.menu, which opens the home', async () => {
    const app = await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    await fireEvent.press(await screen.findByText('CoraAudit'));
    expect(await screen.findByTestId('audit-home')).toBeTruthy();
    expect(app.pathname()).toBe('/m/audit');
  });

  it('has no tile for a person without audit.menu', async () => {
    await renderApp({ session: 'employee', caps: ['audit.access'], server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('CoraAudit')).toBeNull();
  });
});

describe("the Admin Home's audits card", () => {
  /**
   * The card the portal answers for an Admin (its AuditsCard): the inspections in progress, opening /m/audit. This module renders no
   * card of its own (acceptance 10): Home draws it from the server's answer, and this module owns the screen the route names.
   */
  const AUDITS_CARD = {
    id: 'audits',
    label: 'Open audits',
    kind: 'count',
    value: 2,
    display: '2',
    caption: 'inspections in progress',
    icon: 'clip',
    module: 'audit',
    route: '/m/audit',
    proposed: false,
    state: 'ok',
    progress: null,
    tone: 'default',
  };

  const homeServer = () => {
    const server = portalServer();
    server.get(
      '/home',
      ok({
        profile: 'admin',
        greeting: { first_name: 'Test', date: '2026-11-24', line: 'Admin · Resort-wide', line_icon: null },
        needs_you: [],
        cards: { title: 'Resort today', items: [AUDITS_CARD] },
        proposed: { title: '', items: [] },
        shortcuts: [],
        quick_actions: { order: [], editable: false, items: [] },
        room_captain: null,
        highlights: { post: null, review: null },
      }),
    );
    return server;
  };

  // Home's own queries are not written to disk here: a delayed save of one test's cache must not reach the next test.
  const homeModule = { ...homeManifest, persist: false };

  it('is drawn by Home from the server answer, with the route the server names, and opens /m/audit', async () => {
    const app = await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server: homeServer(), manifests: [manifest, homeModule] });
    const card = await screen.findByTestId('home-card-audits');
    expect(card.props.accessibilityLabel).toMatch(/^Open audits: 2, inspections in progress\. Opens /);
    await fireEvent.press(card);
    expect(await screen.findByTestId('audit-home')).toBeTruthy();
    expect(app.pathname()).toBe('/m/audit');
  });

  it('is not drawn when the CoraAudit module is not installed: the route would lead nowhere', async () => {
    await renderApp({ session: 'employee', caps: INSPECTOR_CAPS, server: homeServer(), manifests: [homeModule] });
    await screen.findByTestId('home-screen');
    expect(screen.queryByTestId('home-card-audits')).toBeNull();
  });
});
