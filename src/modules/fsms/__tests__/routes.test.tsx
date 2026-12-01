/**
 * The routes of /m/fsms through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves each file under src/app/m/fsms is a route that renders its screen, that a parameter that is not what it should
 * be never opens a record, that the launcher has a tile for fsms.menu, and that the web paths of the plan open the right screen.
 */
import { act, configure, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { COOK_CAPS, READ_CAPS, TEST_MANIFEST as manifest } from '../board/testing/open';
import { installFsmsRoutes, rawBoard, rawEntry, rawLogRow, rawRecordAnswer, rawRecord, rawSheet, rawSlot, rawTile } from '../board/testing/portal';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

function portalServer() {
  const server = createFakeServer();
  const portal = installFsmsRoutes(server, {
    board: rawBoard({ tiles: [rawTile({ record: rawRecord({ id: 501 }), entries: [rawEntry()], slots: [rawSlot({ status: 'ok', entry_id: 11 })], state: 'ok' })] }),
    records: { 501: rawRecordAnswer() },
    dayLog: [rawLogRow()],
    sheet: rawSheet(),
  });
  return { server, portal };
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a tile and a link do. */
async function go(app: RoutedHarness, href: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(app.pathname()).toBe(href.split('?')[0]);
}

const start = async (caps = COOK_CAPS) => {
  const { server, portal } = portalServer();
  const app = await renderApp({ session: 'employee', caps, server, manifests: [manifest] });
  return { app, server, portal };
};

describe('/m/fsms', () => {
  it('is the board', async () => {
    const { app } = await start();
    await go(app, '/m/fsms');
    expect(await screen.findByTestId('fsms-screen')).toBeTruthy();
    expect(await screen.findByTestId('fsms-tile-temp_log:u7')).toBeTruthy();
  });

  it('opens on the outlet the outlet parameter names', async () => {
    const { app, portal } = await start();
    await go(app, '/m/fsms?outlet=3');
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(portal.queries.board[0]).toMatchObject({ outlet_id: '3' });
  });

  it('opens a record from the tile, to /m/fsms/record/[id]', async () => {
    const { app } = await start();
    await go(app, '/m/fsms');
    await fireEvent.press(await screen.findByTestId('fsms-tile-temp_log:u7-record'));
    expect(await screen.findByTestId('fsms-record-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/fsms/record/501');
  });

  it('goes back to the Home tab from its Back button', async () => {
    const { app } = await start();
    await go(app, '/m/fsms');
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).not.toBe('/m/fsms');
  });
});

describe('/m/fsms/record/[id]', () => {
  it('is the record', async () => {
    const { app } = await start();
    await go(app, '/m/fsms/record/501');
    expect(await screen.findByTestId('fsms-record-screen')).toBeTruthy();
    expect(await screen.findByTestId('fsms-line-11')).toBeTruthy();
  });

  it('never opens a record for a parameter that is not a number', async () => {
    const { app, portal } = await start();
    await go(app, '/m/fsms/record/abc');
    expect(await screen.findByTestId('fsms-record-missing')).toBeTruthy();
    expect(portal.reads.record ?? 0).toBe(0);
  });
});

describe('/m/fsms/day-log and /m/fsms/sheet', () => {
  it('is the day log of the outlet and the day the parameters name', async () => {
    const { app, portal } = await start(READ_CAPS);
    await go(app, '/m/fsms/day-log?outlet=3&date=2026-11-20');
    expect(await screen.findByTestId('fsms-log-screen')).toBeTruthy();
    expect(await screen.findByTestId('fsms-log-11')).toBeTruthy();
    expect(portal.queries.day_log[0]).toMatchObject({ outlet_id: '3', date: '2026-11-20' });
  });

  it('ignores a day that is not a day', async () => {
    const { app, portal } = await start(READ_CAPS);
    await go(app, '/m/fsms/day-log?date=nonsense');
    await screen.findByTestId('fsms-log-11');
    expect(portal.queries.day_log[0].date).not.toBe('nonsense');
  });

  it('is the monthly sheet of the tile and the month the parameters name', async () => {
    const { app, portal } = await start(READ_CAPS);
    await go(app, '/m/fsms/sheet?outlet=2&tile=temp_log%3Au7&month=2026-11');
    expect(await screen.findByTestId('fsms-sheet-screen')).toBeTruthy();
    expect(await screen.findByTestId('fsms-sheet-table')).toBeTruthy();
    expect(portal.queries.sheet[0]).toMatchObject({ outlet_id: '2', tile: 'temp_log:u7', month: '2026-11' });
  });

  it('opens no sheet for a tile that is not a tile key', async () => {
    const { app, portal } = await start(READ_CAPS);
    await go(app, '/m/fsms/sheet?tile=..%2F..%2Fetc');
    expect(await screen.findByTestId('fsms-sheet-missing')).toBeTruthy();
    expect(portal.reads.sheet ?? 0).toBe(0);
  });
});

describe('the launcher and the web paths', () => {
  it('has a tile in the Apps tab for a person who holds fsms.menu', async () => {
    const { app } = await start();
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    await fireEvent.press(await screen.findByText('Food safety'));
    expect(await screen.findByTestId('fsms-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/fsms');
  });

  it('has no tile for a person without fsms.menu', async () => {
    await start(['fsms.access']);
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByText('Food safety')).toBeNull();
  });

  it('is forbidden for a person who may not open food safety', async () => {
    const { app } = await start([]);
    await go(app, '/m/fsms');
    expect(await screen.findByTestId('fsms-forbidden')).toBeTruthy();
  });
});
