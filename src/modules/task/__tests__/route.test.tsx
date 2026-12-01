/**
 * The routes of /m/task through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves each file under src/app/m/task is a route that renders its screen, that a parameter that is not a number never
 * opens a task or a form, that a stranger's task is "not found", and that the Apps tab has a tile for task.menu and the Inbox tab a
 * Tasks section.
 */
import { act, configure, fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, ok, page, renderApp, type RoutedHarness } from '@/testing';
import notificationManifest from '@/modules/notification/module';

import manifest from '../module';
import { CAPS } from '../testing/open';
import { byMe, installTaskRoutes, strangers, toMe } from '../testing/portal';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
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
  installTaskRoutes(server, { tasks: [toMe(1, { title: 'Clean the walk-in' }), byMe(3, { title: 'Count the glassware', start_date: '2026-11-20', due_date: '2026-11-28' }), strangers(6)] });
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

describe('/m/task', () => {
  it('is the task lists, with the open tasks given to the person', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/task');
    expect(await screen.findByTestId('task-hub')).toBeTruthy();
    expect(await screen.findByTestId('task-row-1')).toBeTruthy();
  });

  it('opens on the tab the query names', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/task?tab=by_me');
    expect(await screen.findByTestId('task-row-3')).toBeTruthy();
    expect(screen.queryByTestId('task-row-1')).toBeNull();
  });

  it('opens a task at /m/task/[id], with its title and the comment box', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/task/1');
    expect(await screen.findByTestId('task-detail')).toBeTruthy();
    expect(await screen.findByText('Clean the walk-in')).toBeTruthy();
    expect(await screen.findByLabelText('Write a comment')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(app.pathname()).not.toBe('/m/task/1');
  });

  it('opens the form at /m/task/new', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/task/new');
    expect(await screen.findByTestId('task-form')).toBeTruthy();
    expect(screen.getByLabelText('Title')).toBeTruthy();
  });

  it('opens one task for editing at /m/task/[id]/edit, for the person who gave it out', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/task/3/edit');
    expect(await screen.findByTestId('task-form')).toBeTruthy();
    expect(await screen.findByDisplayValue('Count the glassware')).toBeTruthy();
  });

  it("shows a stranger's task as not found, at the detail and at the form", async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await go(app, '/m/task/6');
    expect(await screen.findByTestId('task-detail-missing')).toBeTruthy();
    await act(async () => {
      router.push('/m/task/6/edit' as never);
    });
    expect(await screen.findByTestId('task-form-missing')).toBeTruthy();
  });

  it('never opens a task or a form for a parameter that is not a number', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await go(app, '/m/task/abc');
    expect(await screen.findByTestId('task-detail-missing')).toBeTruthy();
    await act(async () => {
      router.push('/m/task/abc/edit' as never);
    });
    expect(await screen.findByTestId('task-form-missing')).toBeTruthy();
    expect(server.requests('GET /tasks/:id')).toHaveLength(0);
  });
});

describe('the Inbox tab', () => {
  it("has a Tasks section whose count is the server's task.open and whose rows are at most three open tasks", async () => {
    const server = createFakeServer();
    installTaskRoutes(server, { tasks: [1, 2, 3, 4].map((id) => toMe(id, { title: `Job number ${id}` })) });
    server.get('/inbox/counts', ok({ counts: { 'task.open': 4, 'notification.unread': 0 }, badge: 4, rows: [] }));
    server.get('/notifications', page([]));
    await renderApp({ session: 'employee', caps: [...CAPS, 'notification.access', 'notification.menu'], server, manifests: [notificationManifest, manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/inbox');
    });

    const section = await screen.findByTestId('inbox-section-task');
    expect(within(section).getByText('Tasks')).toBeTruthy();
    expect(await within(section).findByText('4')).toBeTruthy();
    expect(await within(section).findByText('Job number 1')).toBeTruthy();
    expect(within(section).getByText('Job number 3')).toBeTruthy();
    expect(within(section).queryByText('Job number 4')).toBeNull();
    expect(within(section).getByRole('button', { name: 'See all' })).toBeTruthy();
  });
});

describe('the tabs', () => {
  it('has a tile in the Apps tab for a person who holds task.menu', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    await fireEvent.press(await screen.findByText('Tasks'));
    expect(await screen.findByTestId('task-hub')).toBeTruthy();
    expect(app.pathname()).toBe('/m/task');
  });

  it('has no tile for a person without task.menu', async () => {
    await renderApp({ session: 'employee', caps: ['task.access'], server: portalServer(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Tasks')).toBeNull();
  });
});
