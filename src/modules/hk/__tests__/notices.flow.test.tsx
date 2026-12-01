/**
 * Change notices through the whole shell (master plan section 7), with the real registry holding the module's own manifest
 * (acceptance 10): a notice about a visit makes My rooms read again; a notice about a note reads the notes of the open card and not the
 * rooms; a minibar notice reads neither. Rooms are never read on a timer.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { fakeNotice, fakeSocket, ok, type ScreenHarness } from '@/testing';

import { MyRoomsScreen } from '../rooms/MyRoomsScreen';
import { openHk, quietNativeBits, resetHkState } from '../rooms/testing/open';
import { rawNote, rawVisit } from '../rooms/testing/portal';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 8000 });

const SETTINGS = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };

beforeEach(() => {
  resetNetMonitor();
  resetHkState();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

async function settle(app: ScreenHarness, ms = 80) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

async function start() {
  const opened = await openHk(<MyRoomsScreen />, { settings: SETTINGS, noJitter: true, customize: (server) => server.get('/home', ok({ cards: [] })) });
  await screen.findByTestId('hk-list');
  const socket = await goLive(opened.app);
  await settle(opened.app);
  return { ...opened, socket };
}

describe('an hk notice', () => {
  it('about a visit reads My rooms again, and the card shows what changed on another phone', async () => {
    const { server, portal, socket } = await start();
    const before = server.requests('GET /housekeeping/rooms').length;
    expect(screen.getByTestId('hk-room-102-status')).toHaveTextContent('To do');

    portal.visits['102:morning'] = rawVisit({ id: 61, room_no: '102' });
    socket.emit([fakeNotice('hk', 'visit', 61, 'checked_in', 7001)]);

    await waitFor(() => expect(server.requests('GET /housekeeping/rooms').length).toBe(before + 1));
    await waitFor(() => expect(screen.getByTestId('hk-room-102-status')).toHaveTextContent('In progress'));
    expect(screen.getByText('1 in progress')).toBeTruthy();
  });

  it('about a note reads the notes of the open card, not the rooms', async () => {
    const { app, server, portal, socket } = await start();
    await fireEvent.press(screen.getByTestId('hk-room-101-head'));
    await screen.findByTestId('hk-notes');
    await waitFor(() => expect(server.requests('GET /housekeeping/notes').length).toBeGreaterThanOrEqual(1));
    await settle(app, 0);
    const rooms = server.requests('GET /housekeeping/rooms').length;
    const notes = server.requests('GET /housekeeping/notes').length;

    portal.notes['101'] = [rawNote('tv-9', 'Written on the TV board')];
    socket.emit([fakeNotice('hk', 'note', '101', 'created', 7002)]);

    await waitFor(() => expect(server.requests('GET /housekeeping/notes').length).toBe(notes + 1));
    expect(await screen.findByText('Written on the TV board')).toBeTruthy();
    expect(server.requests('GET /housekeeping/rooms').length).toBe(rooms);
  });

  it('about the minibar reads neither the rooms nor the notes', async () => {
    const { server, socket, app } = await start();
    const rooms = server.requests('GET /housekeeping/rooms').length;
    socket.emit([fakeNotice('hk', 'minibar', 'card-1', 'updated', 7003)]);
    await settle(app, 200);
    expect(server.requests('GET /housekeeping/rooms').length).toBe(rooms);
    expect(server.requests('GET /housekeeping/notes')).toHaveLength(0);
  });

  it('a notice of another module leaves the rooms alone', async () => {
    const { server, socket, app } = await start();
    const rooms = server.requests('GET /housekeeping/rooms').length;
    socket.emit([fakeNotice('exit_pass', 'pass', 3, 'approved', 7004)]);
    await settle(app, 200);
    expect(server.requests('GET /housekeeping/rooms').length).toBe(rooms);
  });
});
