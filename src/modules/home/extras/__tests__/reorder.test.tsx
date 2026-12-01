/**
 * Reordering the quick-action tiles (acceptance 4, HOME-03): optimistic, saved with PUT /me/quick-actions through the outbox
 * (kind "reorder"), a newer pending reorder replaces an older one, a refusal puts the previous order back with a toast, and the
 * server's own list is written into every cached Home entry. The order is never read from /me.
 */
import { act, screen, waitFor } from '@testing-library/react-native';

import { validationFailed, ok, type FakeServer } from '@/testing';
import { wipeUserData } from '@/lib/storage';

import { homeSummaryKey } from '../../keys';
import type { HomeData } from '../../types';
import { QUICK_ACTIONS_PATH, REORDER_KIND } from '../api';
import { REJECTED_MESSAGE, REJECTED_UNRESTORED_MESSAGE, readOrder, reorderHandler, requestReorder, writeOrderEverywhere } from '../quickActions';

import { admin, clone, homeAnswer, openHomeTab, patient, resetExtras } from '../testing/helpers';

patient();

beforeEach(() => resetExtras());

const WRITE = 'PUT /me/quick-actions';
const ORIGINAL: string[] = admin.quick_actions.order;
/** What the server would save for these ids: the same list, then the defaults the person is missing. */
const normalised = (order: string[]) => [...order, 'todays_activities'];

const cachedOrder = (app: { client: { getQueryData: (key: readonly unknown[]) => unknown } }, key: readonly unknown[] = homeSummaryKey()) =>
  (app.client.getQueryData(key) as { data: HomeData }).data.quick_actions.order;

/** The grid needs its width to place the tiles; the accessibility action is what a screen reader user does. */
async function layoutGrid() {
  await screen.findByRole('button', { name: 'Edit' });
  await act(async () => {
    screen.getByTestId('quick-action-grid').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 350, height: 200 } } });
  });
}
const moveRight = (name: string) =>
  act(async () => {
    screen.getByRole('button', { name }).props.onAccessibilityAction({ nativeEvent: { actionName: 'moveRight' } });
  });

function savesLikeTheServer(server: FakeServer) {
  server.put(QUICK_ACTIONS_PATH, (request) => ok({ order: normalised((request.body as { order: string[] }).order) }), { idempotency: 'required' });
}

/** Holds the answer of the save until `release()`. */
function holdSave(server: FakeServer) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.put(
    QUICK_ACTIONS_PATH,
    async (request) => {
      await gate;
      return ok({ order: normalised((request.body as { order: string[] }).order) });
    },
    { idempotency: 'required' },
  );
  return () => release();
}

describe('a move on Home', () => {
  it('shows the new order at once and saves the whole order through the outbox as a "reorder"', async () => {
    const { app, server } = await openHomeTab();
    const release = holdSave(server);
    await layoutGrid();
    const meBefore = server.requests('GET /me').length;

    await moveRight('WiFi code');

    // At once: the cached summary and the tiles on screen have the new order, before the server has answered.
    const moved = ['my_room', 'wifi', ...ORIGINAL.slice(2)];
    expect(cachedOrder(app)).toEqual(moved);
    await waitFor(() => expect(app.outbox()).toBeTruthy());
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));
    const [sent] = server.requests(WRITE);
    expect(sent.body).toEqual({ order: moved });
    expect(sent.idempotencyKey).toBeTruthy();
    const entries = await app.outbox().list({ module: 'home' });
    expect(entries.map((entry) => ({ kind: entry.kind, method: entry.method, path: entry.path }))).toEqual([
      { kind: REORDER_KIND, method: 'PUT', path: QUICK_ACTIONS_PATH },
    ]);

    // The server's own normalised list (the saved ids, then the defaults) replaces the guess, in the cache.
    release();
    await waitFor(() => expect(cachedOrder(app)).toEqual(normalised(moved)));
    // The order is never read from /me.
    expect(server.requests('GET /me')).toHaveLength(meBefore);
  });

  it('writes the server\'s answer into every cached Home entry, whatever the layout', async () => {
    const { app, server } = await openHomeTab();
    savesLikeTheServer(server);
    await layoutGrid();
    // Another layout is in the cache too (an earlier preview).
    const other = clone(admin);
    other.profile = 'hod';
    other.previewing = true;
    app.client.setQueryData(homeSummaryKey('hod'), { data: other, meta: {} });

    await moveRight('WiFi code');

    const moved = ['my_room', 'wifi', ...ORIGINAL.slice(2)];
    await waitFor(() => expect(cachedOrder(app)).toEqual(normalised(moved)));
    expect(cachedOrder(app, homeSummaryKey('hod'))).toEqual(normalised(moved));
  });
});

describe('a newer reorder replaces an older one that has not been tried', () => {
  it('keeps one entry in the outbox, with the newest order, and sends it once', async () => {
    const { app, server } = await openHomeTab();
    savesLikeTheServer(server);
    await layoutGrid();
    await app.setOnline(false);

    await moveRight('WiFi code');
    const firstId = await waitFor(async () => {
      const list = await app.outbox().list({ module: 'home', kind: REORDER_KIND, states: ['pending'] });
      expect(list).toHaveLength(1);
      return list[0].id;
    });

    await moveRight('WiFi code');
    await waitFor(async () => {
      const list = await app.outbox().list({ module: 'home', kind: REORDER_KIND, states: ['pending'] });
      expect(list).toHaveLength(1);
      expect(list[0].id).not.toBe(firstId);
    });
    const newest = ['my_room', 'service_charge', 'wifi', ...ORIGINAL.slice(3)];
    expect(cachedOrder(app)).toEqual(newest);
    expect((await app.outbox().list({ module: 'home', kind: REORDER_KIND, states: ['pending'] }))[0].body).toEqual({ order: newest });
    expect(server.requests(WRITE)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)[0].body).toEqual({ order: newest });
    await waitFor(() => expect(cachedOrder(app)).toEqual(normalised(newest)));
  });

  it('does nothing for the order that is already shown', async () => {
    const { app, server } = await openHomeTab();
    savesLikeTheServer(server);
    await screen.findByRole('button', { name: 'Edit' });

    const id = await requestReorder({ client: app.client, order: ORIGINAL });

    expect(id).toBeNull();
    expect(await app.outbox().list({ module: 'home' })).toHaveLength(0);
    expect(server.requests(WRITE)).toHaveLength(0);
  });
});

describe('a refusal', () => {
  it('puts the previous order back and says so in a toast', async () => {
    const { app, server } = await openHomeTab();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.put(
      QUICK_ACTIONS_PATH,
      async () => {
        await gate;
        return validationFailed({ order: ['The order is not valid.'] });
      },
      { idempotency: 'required' },
    );
    await layoutGrid();

    await moveRight('WiFi code');
    expect(cachedOrder(app)).toEqual(['my_room', 'wifi', ...ORIGINAL.slice(2)]);
    release();

    await waitFor(() => expect(cachedOrder(app)).toEqual(ORIGINAL));
    expect(await screen.findByText(REJECTED_MESSAGE)).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(1);
  });

  it('goes back to the order before the first unsent change when a replaced reorder is refused', async () => {
    const { app, server } = await openHomeTab();
    server.put(QUICK_ACTIONS_PATH, validationFailed({ order: ['The order is not valid.'] }), { idempotency: 'required' });
    await layoutGrid();
    await app.setOnline(false);

    await moveRight('WiFi code');
    await moveRight('WiFi code');
    await waitFor(() => expect(cachedOrder(app)).toEqual(['my_room', 'service_charge', 'wifi', ...ORIGINAL.slice(3)]));
    await app.setOnline(true);

    await waitFor(() => expect(cachedOrder(app)).toEqual(ORIGINAL));
    expect(server.requests(WRITE)).toHaveLength(1);
  });

  it('asks Home again, and promises no restore, when there is no order to put back (a reorder from before a restart)', async () => {
    const { app, server } = await openHomeTab();
    await layoutGrid();
    // The optimistic order of a reorder queued before the app restarted: the saved cache shows it, and no baseline is known.
    const unsaved = ['my_room', 'wifi', ...ORIGINAL.slice(2)];
    writeOrderEverywhere(app.client, unsaved);
    const reads = server.requests('GET /home').length;

    await act(async () => {
      reorderHandler.onRejected?.({ id: 'queued-before-restart' } as never, { message: 'No' } as never);
    });

    expect(await screen.findByText(REJECTED_UNRESTORED_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(REJECTED_MESSAGE)).toBeNull();
    // The server's saved order comes back with the fresh read.
    await waitFor(() => expect(server.requests('GET /home').length).toBeGreaterThan(reads));
    await waitFor(() => expect(cachedOrder(app)).toEqual(ORIGINAL));
  });
});

describe('an older answer does not undo a newer reorder', () => {
  it('never shows the older order again once the newer one was shown', async () => {
    const { app, server } = await openHomeTab();
    const seen: string[][] = [];
    const stop = app.client.getQueryCache().subscribe(() => {
      const state = app.client.getQueryData(homeSummaryKey()) as { data: HomeData } | undefined;
      const order = state?.data.quick_actions.order;
      if (order && (seen.length === 0 || seen[seen.length - 1].join() !== order.join())) seen.push([...order]);
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    server.put(
      QUICK_ACTIONS_PATH,
      async (request) => {
        calls += 1;
        // The first save is slow: the second reorder is made while it is on its way and cannot replace it.
        if (calls === 1) await gate;
        return ok({ order: (request.body as { order: string[] }).order });
      },
      { idempotency: 'required' },
    );
    await layoutGrid();

    await moveRight('WiFi code');
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));
    await moveRight('WiFi code');
    const second = ['my_room', 'service_charge', 'wifi', ...ORIGINAL.slice(3)];
    expect(cachedOrder(app)).toEqual(second);
    release();

    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(2));
    await waitFor(() => expect(server.requests(WRITE)[1].status).toBe(200));
    await app.flush();
    stop();

    const first = ['my_room', 'wifi', ...ORIGINAL.slice(2)];
    const firstAt = seen.findIndex((order) => order.join() === first.join());
    const secondAt = seen.findIndex((order) => order.join() === second.join());
    expect(firstAt).toBeGreaterThanOrEqual(0);
    expect(secondAt).toBeGreaterThan(firstAt);
    // After the second order was shown, the first one never came back.
    expect(seen.slice(secondAt).some((order) => order.join() === first.join())).toBe(false);
    expect(cachedOrder(app)).toEqual(second);
  });
});

describe('a Home read that races the save', () => {
  const READ = 'GET /home';

  it('does not paint the old order back when a read that began before the save lands after it', async () => {
    const { app, server } = await openHomeTab();
    const releaseSave = holdSave(server);
    await layoutGrid();

    // The next Home read takes the person's row as it is when the read starts, then is slow.
    let releaseRead: () => void = () => undefined;
    const readGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    let reads = 0;
    let slowReadStarted = false;
    server.get('/home', async () => {
      reads += 1;
      const body = homeAnswer(server, admin, undefined);
      if (reads === 1) {
        slowReadStarted = true;
        await readGate;
      }
      return ok(body);
    });

    await moveRight('WiFi code');
    const moved = ['my_room', 'wifi', ...ORIGINAL.slice(2)];
    await waitFor(async () => expect(await app.outbox().list({ module: 'home', kind: REORDER_KIND })).toHaveLength(1));
    // A Home read starts while the save is on its way (a reconnect, a focus change).
    await act(async () => {
      void app.client.refetchQueries({ queryKey: homeSummaryKey() });
    });
    await waitFor(() => expect(slowReadStarted).toBe(true));

    // The save is answered first, then the slow read lands with the order from before the save.
    releaseSave();
    await waitFor(() => expect(server.requests(WRITE).some((request) => request.status === 200)).toBe(true));
    await waitFor(() => expect(cachedOrder(app)).toEqual(normalised(moved)));
    releaseRead();
    await waitFor(() => expect(server.requests(READ).length).toBeGreaterThanOrEqual(2));
    await app.flush();

    expect(cachedOrder(app)).toEqual(normalised(moved));
  });

  it('keeps the queued order on screen when a Home read lands before the save is answered', async () => {
    const { app, server } = await openHomeTab();
    const releaseSave = holdSave(server);
    await layoutGrid();

    await moveRight('WiFi code');
    const moved = ['my_room', 'wifi', ...ORIGINAL.slice(2)];
    await waitFor(async () => expect(await app.outbox().list({ module: 'home', kind: REORDER_KIND })).toHaveLength(1));
    const readsBefore = server.requests(READ).length;

    // The read answers the order from before the save (nothing is saved yet).
    await act(async () => {
      await app.client.refetchQueries({ queryKey: homeSummaryKey() });
    });
    expect(server.requests(READ).length).toBeGreaterThan(readsBefore);
    expect(cachedOrder(app)).toEqual(moved);

    releaseSave();
    await waitFor(() => expect(cachedOrder(app)).toEqual(normalised(moved)));
  });
});

describe('the pieces', () => {
  it('reads the order of the layout on screen, else any cached one', async () => {
    const { app } = await openHomeTab();
    await screen.findByRole('button', { name: 'Edit' });
    const other = clone(admin);
    other.quick_actions.order = ['tasks', 'wifi'];
    app.client.setQueryData(homeSummaryKey('hod'), { data: other, meta: {} });

    expect(readOrder(app.client)).toEqual(ORIGINAL);
    expect(readOrder(app.client, 'hod')).toEqual(['tasks', 'wifi']);
    expect(readOrder(app.client, 'employee')).toEqual(ORIGINAL);
  });

  it('writes an order only into entries whose order differs, and keeps their age', async () => {
    const { app } = await openHomeTab();
    await screen.findByRole('button', { name: 'Edit' });
    const before = app.client.getQueryState(homeSummaryKey())?.dataUpdatedAt;

    writeOrderEverywhere(app.client, ORIGINAL);
    expect(app.client.getQueryState(homeSummaryKey())?.dataUpdatedAt).toBe(before);

    writeOrderEverywhere(app.client, ['tasks', ...ORIGINAL.slice(0, 9)]);
    expect(cachedOrder(app)).toEqual(['tasks', ...ORIGINAL.slice(0, 9)]);
    expect(app.client.getQueryState(homeSummaryKey())?.dataUpdatedAt).toBe(before);
  });

  it('forgets what was waiting at sign-out: the answer of an old reorder changes nothing for the next person', async () => {
    const { app, server } = await openHomeTab();
    savesLikeTheServer(server);
    await layoutGrid();
    await app.setOnline(false);
    await moveRight('WiFi code');
    await waitFor(async () => expect(await app.outbox().list({ module: 'home', kind: REORDER_KIND, states: ['pending'] })).toHaveLength(1));

    await act(async () => {
      await wipeUserData();
    });

    // The cache was emptied and the bound client forgotten, so a late answer has nowhere to write.
    expect(app.client.getQueryData(homeSummaryKey())).toBeUndefined();
    reorderHandler.onDone?.({ id: 'late' } as never, { order: ['tasks'] });
    reorderHandler.onRejected?.({ id: 'later' } as never, { message: 'No' } as never);
    expect(app.client.getQueryData(homeSummaryKey())).toBeUndefined();
  });
});
