/**
 * The route /m/my_room through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves the files under src/app/m/my_room are a route that renders the screen, that the Apps tab has a tile for a
 * person who holds my_room.menu and opens the screen from it, that Back leaves it, and that a tap on an accommodation push opens the
 * screen (the shell's own link code) and reads the room again.
 */
import fs from 'node:fs';
import path from 'node:path';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { openLinkInput } from '@/features/shell/wiring';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, createTestQueryClient, ok, renderApp, type RoutedHarness } from '@/testing';

import { MY_ROOM_KEY } from '../keys';
import manifest from '../module';
import { MY_ROOM } from '../testing/model';
import { CAPS, answer, iAmCaptainAnswer, installRoomRoute } from '../testing/portal';

/** src/app/m/my_room: this folder (src/modules/my_room/__tests__) is three levels below src. */
const ROUTES = path.join(__dirname, '..', '..', '..', 'app', 'm', 'my_room');

beforeEach(() => resetNetMonitor());

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as the tile, a link and a push do. */
async function openScreen(app: RoutedHarness) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push('/m/my_room');
  });
  expect(await screen.findByTestId('my-room-screen')).toBeTruthy();
  expect(app.pathname()).toBe('/m/my_room');
}

async function openApps() {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.navigate('/apps');
  });
  expect(await screen.findByTestId('apps-screen')).toBeTruthy();
}

describe('the route files', () => {
  it('exist, and are thin: the page only renders the screen of the module', () => {
    const page = fs.readFileSync(path.join(ROUTES, 'index.tsx'), 'utf8');
    expect(page).toContain("from '@/modules/my_room/screens/MyRoomScreen'");
    expect(page.split('\n').length).toBeLessThan(15);

    const layout = fs.readFileSync(path.join(ROUTES, '_layout.tsx'), 'utf8');
    expect(layout).toContain("from 'expo-router'");
    expect(layout.split('\n').length).toBeLessThan(25);
  });
});

describe('/m/my_room in the real app', () => {
  it('opens the screen from its route file and shows the room', async () => {
    const server = createFakeServer();
    installRoomRoute(server);
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await openScreen(app);

    expect((await screen.findByTestId('my-room-label')).props.children).toBe('Room A-07');
    expect(server.requests('GET /me/room')).toHaveLength(1);
  });

  it('shows the forbidden state for a person without my_room.access, and asks the server for nothing', async () => {
    const server = createFakeServer();
    installRoomRoute(server);
    const app = await renderApp({ session: 'employee', caps: ['my_room.menu'], server, manifests: [manifest] });
    await openScreen(app);

    expect(await screen.findByTestId('my-room-forbidden')).toBeTruthy();
    expect(server.requests('GET /me/room')).toHaveLength(0);
  });

  it('has a tile in the Apps tab for a person who holds my_room.menu, and the tile opens the screen', async () => {
    const server = createFakeServer();
    installRoomRoute(server);
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await openApps();

    await fireEvent.press(await screen.findByText('My Room'));

    expect(await screen.findByTestId('my-room-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/my_room');
  });

  it('has no tile for a person without my_room.menu', async () => {
    await renderApp({ session: 'employee', caps: ['my_room.access'], server: createFakeServer(), manifests: [manifest] });
    await openApps();

    expect(screen.queryByText('My Room')).toBeNull();
  });

  it('leaves through the Back button, back to the screen it was opened from', async () => {
    const server = createFakeServer();
    installRoomRoute(server);
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await openScreen(app);
    await screen.findByTestId('my-room-label');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('my-room-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/my_room');
  });
});

describe('an accommodation push', () => {
  it('opens My Room when it is tapped: the shell resolves the push to /m/my_room', async () => {
    const server = createFakeServer();
    installRoomRoute(server);
    const app = await renderApp({ session: 'employee', caps: CAPS, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    let outcome: string | undefined;

    await act(async () => {
      outcome = openLinkInput({ type: 'accommodation_assigned', url: '/my-room' }, { router });
    });

    expect(outcome).toBe('opened');
    expect((await screen.findByTestId('my-room-label')).props.children).toBe('Room A-07');
    expect(app.pathname()).toBe('/m/my_room');
  });

  it('reads the room again when it opens, even with a fresh copy saved: the captain the push is about is the one shown', async () => {
    // The phone saved the room five seconds ago, with the old captain ...
    const client = createTestQueryClient();
    client.setQueryData(MY_ROOM_KEY, { data: MY_ROOM, meta: {} }, { updatedAt: Date.now() - 5_000 });
    // ... and the push says the captain changed.
    const server = createFakeServer();
    installRoomRoute(server, ok(answer(iAmCaptainAnswer())));
    await renderApp({ session: 'employee', caps: CAPS, server, client, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');

    await act(async () => {
      openLinkInput({ type: 'accommodation_leader', route: '/m/my_room' }, { router });
    });

    expect(await screen.findByText("You are this week's captain")).toBeTruthy();
    expect(screen.queryByText("Test Person 0001 is this week's captain")).toBeNull();
    expect(server.requests('GET /me/room')).toHaveLength(1);
  });
});
