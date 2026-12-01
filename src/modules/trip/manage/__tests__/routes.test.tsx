/**
 * The six route files of part 2 through the real app: each file under src/app/m/trip is a route that renders its screen with the
 * id (or the tab) from the path, and a static route is not mistaken for the trip `[id]`.
 */
import { act, configure, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { testManifest } from '../../testing/manifest';
import { detail, person } from '../../testing/portal';
import { MANAGE_CAPS, SECURITY_CAPS, createManagePortal, installManageRoutes, managed } from '../testing/portal';

// The real date and time picker is tested in the datetime kit.
jest.mock('@/features/datetime', () => ({
  ...jest.requireActual('@/features/datetime'),
  DateTimeField: jest.requireActual('../testing/stubDateTime').StubDateTimeField,
}));

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 6000 });

beforeEach(() => resetNetMonitor());

function portalServer() {
  const server = createFakeServer();
  const portal = createManagePortal(
    [managed(detail({ id: 7, name: 'Island walk', can: { join: true, leave: false, manage: true, roll_call: true }, staff: [{ person: person(1) }] }))],
    [person(5)],
  );
  installManageRoutes(server, portal);
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a tile and a link do. */
async function openRoute(app: RoutedHarness, path: string, testID: string, pathname = path) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(path as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(pathname);
}

const ADMIN_CAPS = [...MANAGE_CAPS, 'trip.security'];

describe('/m/trip/manage', () => {
  it('opens the manager\'s list from its route file, and not the trip [id]', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'hod', caps: MANAGE_CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/manage', 'trip-manage-screen');
    expect(await screen.findByText('Island walk')).toBeTruthy();
    expect(server.requests('GET /trips')[0].query.scope).toBe('manage');
    expect(server.requests('GET /trips/:id')).toHaveLength(0);
  });

  it('opens on History when the path says ?tab=history', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'hod', caps: MANAGE_CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/manage?tab=history', 'trip-manage-screen', '/m/trip/manage');
    await screen.findByText('No past trips yet');
    expect(server.requests('GET /trips').some((request) => request.query.scope === 'history')).toBe(true);
  });
});

describe('/m/trip/security', () => {
  it('opens the trip desk from its route file', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'security', caps: SECURITY_CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/security', 'trip-security-screen');
    expect(await screen.findByText('Island walk')).toBeTruthy();
    expect(server.requests('GET /trips')[0].query.scope).toBe('security');
  });
});

describe('/m/trip/new', () => {
  it('opens the form of a new trip from its route file, and not the trip [id]', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'hod', caps: MANAGE_CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/new', 'trip-form');
    expect(await screen.findByRole('button', { name: 'Create trip' })).toBeTruthy();
    expect(server.requests('GET /trips/:id')).toHaveLength(0);
  });
});

describe('/m/trip/[id]/edit', () => {
  it('opens the form of one trip with the id from the path', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'hod', caps: MANAGE_CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/7/edit', 'trip-form');
    expect((await screen.findByTestId('trip-name')).props.value).toBe('Island walk');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(server.requests('GET /trips/:id')[0].path).toBe('/trips/7');
  });
});

describe('/m/trip/[id]/people', () => {
  it('opens the manager\'s list of people of one trip', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'hod', caps: MANAGE_CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/7/people', 'trip-people-screen');
    expect(await screen.findByText('Sample Person 1')).toBeTruthy();
    expect(server.requests('GET /trips/:id')[0].path).toBe('/trips/7');
  });
});

describe('/m/trip/[id]/roll-call', () => {
  it('opens the roll call of one trip', async () => {
    const server = portalServer();
    const app = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server, manifests: [testManifest] });
    await openRoute(app, '/m/trip/7/roll-call', 'trip-roll-call-screen');
    expect(await screen.findByText('Sample Person 1')).toBeTruthy();
    expect(server.requests('GET /trips/:id/roll-call')[0].path).toBe('/trips/7/roll-call');
  });
});
