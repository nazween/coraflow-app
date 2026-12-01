/**
 * A change notice about food safety makes the board that is on screen read again (acceptance 3: "it refetches on an fsms notice and
 * on focus"), and a settings notice makes the bootstrap read again. The notices come through the socket the way the relay sends them.
 */
import React from 'react';
import { configure, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { fakeNotice, fakeSocket } from '@/testing';

import { BoardScreen } from '../board/screens/BoardScreen';
import { openScreen } from '../board/testing/open';
import { rawBoard, rawTile } from '../board/testing/fixtures';

jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

const OPTIONS = {
  noJitter: true,
  settings: { realtime: { versions: true, socket: true, host: 'relay.test', key: 'k' } },
};

async function live(portalBoard = rawBoard()) {
  const opened = await openScreen(<BoardScreen />, { ...OPTIONS, portal: { board: portalBoard } });
  await screen.findByTestId('fsms-tile-temp_log:u7');
  const socket = fakeSocket(opened.app.me?.user.id ?? 0);
  socket.connect();
  await waitFor(() => expect(socket.live).toBe(true));
  return { ...opened, socket };
}

describe('a notice about a line or a record', () => {
  it('reads the board again, and shows what changed', async () => {
    const { portal, socket } = await live();
    const before = portal.reads.board;
    expect(screen.queryByTestId('fsms-tile-temp_log:u9')).toBeNull();

    portal.board = rawBoard({ tiles: [rawTile(), rawTile({ key: 'temp_log:u9', unit_id: 9, title: 'Test Chiller 2' })] });
    socket.emit([fakeNotice('fsms', 'record', 501, 'created')]);

    expect(await screen.findByTestId('fsms-tile-temp_log:u9')).toBeTruthy();
    expect(portal.reads.board).toBeGreaterThan(before);
  });

  it('reads the board once for a burst of notices', async () => {
    const { portal, socket } = await live();
    const before = portal.reads.board;
    socket.emit([fakeNotice('fsms', 'record', 501, 'updated'), fakeNotice('fsms', 'record', 502, 'submitted'), fakeNotice('fsms', 'record', 503, 'verified')]);
    await waitFor(() => expect(portal.reads.board).toBeGreaterThan(before));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(portal.reads.board - before).toBe(1);
  });

  it('leaves the bootstrap alone', async () => {
    const { portal, socket } = await live();
    const board = portal.reads.board;
    const bootstrap = portal.reads.bootstrap;
    socket.emit([fakeNotice('fsms', 'record', 501, 'created')]);
    await waitFor(() => expect(portal.reads.board).toBeGreaterThan(board));
    expect(portal.reads.bootstrap).toBe(bootstrap);
  });
});

describe('a notice about the settings', () => {
  it('reads the bootstrap again: the forms and the outlets may have changed', async () => {
    const { portal, socket } = await live();
    const before = portal.reads.bootstrap;
    socket.emit([fakeNotice('fsms', 'settings', null, 'updated')]);
    await waitFor(() => expect(portal.reads.bootstrap).toBeGreaterThan(before));
  });
});

describe('a notice of another module', () => {
  it('does not touch the board', async () => {
    const { portal, socket } = await live();
    const before = portal.reads.board;
    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved')]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(portal.reads.board).toBe(before);
  });
});
