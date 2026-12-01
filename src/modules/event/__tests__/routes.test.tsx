/**
 * The routes of /m/event through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves each file under src/app/m/event is a route that renders its screen with the id of the path, that the
 * Apps tab has a tile for the module, that a link from the website opens the right screen, and that a person without access
 * is told so.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createRegistry } from '@/lib/modules';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { CAPS, createPortal, installEventRoutes, individual, teamEvent } from '../testing/portal';

// The saved cache of one test would reach the next one: these tests run with the events left out of it.
const testManifest = { ...manifest, persist: false };

beforeEach(() => {
  resetOutboxState();
});

function portal() {
  const server = createFakeServer();
  installEventRoutes(server, createPortal([individual({ id: 1 }), teamEvent({ id: 2 }), individual({ id: 3, name: 'Long gone', starts_at: '2020-01-04T14:00:00+05:00', ends_at: '2020-01-04T16:00:00+05:00' })]));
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

describe('/m/event', () => {
  it('opens the upcoming events from its route file', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/event', 'event-upcoming');
    expect(await screen.findByTestId('event-card-1')).toBeTruthy();
    expect(screen.getByTestId('event-card-2')).toBeTruthy();
  });

  it('opens the past events from its route file', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/event/history', 'event-history');
    expect(await screen.findByTestId('event-card-3')).toBeTruthy();
    expect(screen.queryByTestId('event-card-1')).toBeNull();
  });

  it('opens one event with the id of the path', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/event/1', 'event-detail');
    expect(await screen.findByTestId('event-detail-name')).toHaveTextContent('Beach football');
  });

  it('opens the teams and the participants of an event with the id of the path', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/event/2/teams', 'event-teams');
    expect(await screen.findByTestId('team-card-11')).toBeTruthy();

    await act(async () => {
      router.push('/m/event/2/participants' as never);
    });
    expect(await screen.findByTestId('event-participants')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event/2/participants');
  });

  it('says it could not find an event whose id in the path is not a number', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.push('/m/event/abc' as never);
    });
    expect(await screen.findByTestId('event-detail-missing')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event/abc');
  });

  it('opens the event of a card pressed on the upcoming list', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await openRoute(app, '/m/event', 'event-upcoming');
    await fireEvent.press(await screen.findByTestId('event-card-1'));
    expect(await screen.findByTestId('event-detail')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event/1');
  });

  it('opens the teams from a web link to joining an event', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    // The shell asks the registry for the route of a web path, then pushes what it answers.
    const route = createRegistry([testManifest]).resolveWebUrl('/portal/events/2/join');
    expect(route).toBe('/m/event/2/teams');
    await act(async () => {
      router.push(route as never);
    });
    expect(await screen.findByTestId('event-teams')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event/2/teams');
  });

  it('shows the no access state for a person without event.access', async () => {
    const server = portal();
    const app = await renderApp({ session: 'employee', caps: ['me.access'], server, manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.push('/m/event' as never);
    });
    expect(await screen.findByTestId('event-upcoming-forbidden')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event');
    expect(server.requests('GET /events')).toHaveLength(0);
  });

  it('is a tile in the Apps tab for a person who holds event.menu, and the tile opens the events', async () => {
    const app = await renderApp({ session: 'employee', caps: CAPS, server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();

    await fireEvent.press(await screen.findByText('Events'));

    expect(await screen.findByTestId('event-upcoming')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event');
  });

  it('is no tile for a person without event.menu', async () => {
    await renderApp({ session: 'employee', caps: ['event.access'], server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Events')).toBeNull();
  });
});
