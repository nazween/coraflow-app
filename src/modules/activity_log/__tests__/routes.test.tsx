/**
 * The routes of /m/activity_log through the real app: the route files, the boot gate and the navigator, with the module's own
 * manifest installed. It proves each file under src/app/m/activity_log is a route that renders its screen, that the trail
 * reads its type and id from the path, that the Apps tab has no tile for the module, and that Back leaves a screen.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { ADMIN_CAPS, SUPER_ADMIN_CAPS, installActivityLogRoutes, signinLog, trailEntry, userLog } from '../testing/fixtures';

function portal() {
  const server = createFakeServer();
  installActivityLogRoutes(server, {
    users: [userLog(1)],
    signins: [signinLog(1)],
    trails: { 'trip/12': [trailEntry(1)], 'attendance_sheet/3': [trailEntry(2, { text: 'A sheet was signed' })] },
  });
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a link or a push does. */
async function openRoute(app: RoutedHarness, href: string, testID: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(href);
}

describe('/m/activity_log', () => {
  it('opens the index from its route file, and each row opens its log', async () => {
    const app = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/activity_log', 'activity-log-screen');

    await fireEvent.press(screen.getByTestId('activity-log-users'));
    expect(await screen.findByTestId('user-log-screen')).toBeTruthy();
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    expect(app.pathname()).toBe('/m/activity_log/users');

    // Back returns to the list of logs, then Back again to the Home tab.
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('activity-log-screen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('activity-log-signins'));
    expect(await screen.findByTestId('signin-log-screen')).toBeTruthy();
    expect(await screen.findByText('Test Person 01 (TP9001)')).toBeTruthy();
  });

  it('opens the user log and the sign-in log straight from their own routes', async () => {
    const app = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/activity_log/users', 'user-log-screen');
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    await act(async () => {
      router.replace('/m/activity_log/signins' as never);
    });
    expect(await screen.findByTestId('signin-log-screen')).toBeTruthy();
  });

  it('shows the no access state on the routes for a person without activity_log.access', async () => {
    const server = portal();
    const app = await renderApp({ session: 'employee', caps: ['me.access'], server, manifests: [manifest] });
    await openRoute(app, '/m/activity_log/users', 'user-log-screen');
    expect(await screen.findByTestId('user-log-forbidden')).toBeTruthy();
    expect(server.requests('GET /admin/activity-log')).toHaveLength(0);
  });

  it('has no tile in the Apps tab, even for a person who holds both keys', async () => {
    await renderApp({ session: 'admin', caps: ADMIN_CAPS, server: portal(), manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Activity log')).toBeNull();
  });
});

describe('/m/activity_log/trail/<type>/<id>', () => {
  it('reads the type and the id from the path and shows the trail', async () => {
    const server = portal();
    const app = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server, manifests: [manifest] });
    await openRoute(app, '/m/activity_log/trail/trip/12', 'trail-screen');

    expect(await screen.findByText('Test Person 01 (TP9001) changed the trip')).toBeTruthy();
    expect(screen.getByText('Trip 12')).toBeTruthy();
    expect(server.requests('GET /admin/activity-trail/:type/:id')[0].path).toBe('/admin/activity-trail/trip/12');
  });

  it('reads an attendance sheet', async () => {
    const app = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/activity_log/trail/attendance_sheet/3', 'trail-screen');
    expect(await screen.findByText('A sheet was signed')).toBeTruthy();
  });

  it('shows the not found state for a type that is not a trip, an event or a sheet', async () => {
    const server = portal();
    const app = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server, manifests: [manifest] });
    await openRoute(app, '/m/activity_log/trail/task/12', 'trail-screen');
    expect(await screen.findByTestId('trail-not-found')).toBeTruthy();
    expect(server.requests('GET /admin/activity-trail/:type/:id')).toHaveLength(0);
  });

  it('shows the forbidden state for a Super Admin, who holds access but not the trail key', async () => {
    const server = portal();
    const app = await renderApp({ session: 'admin', caps: SUPER_ADMIN_CAPS, server, manifests: [manifest] });
    await openRoute(app, '/m/activity_log/trail/trip/12', 'trail-screen');
    expect(await screen.findByTestId('trail-forbidden')).toBeTruthy();
    expect(server.requests('GET /admin/activity-trail/:type/:id')).toHaveLength(0);
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const app = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/activity_log/trail/trip/12', 'trail-screen');
    await screen.findByText('Test Person 01 (TP9001) changed the trip');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('trail-screen')).toBeNull();
  });
});
