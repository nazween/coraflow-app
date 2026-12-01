import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSqlDb } from '../db';
import { createOutbox } from '../outbox';
import { createManualClock } from '../testing/clock';
import { createNodeSqliteDriver, loadNodeSqlite } from '../testing/nodeSqlite';
import type { OutboxEntry, OutboxOptions, SendContext, SendResult } from '../types';

/**
 * The outbox on real SQL, with the database file closed and opened again between runs: what an app restart does.
 * (The expo-sqlite build of the same SQL runs on the phone; here Node's SQLite stands in for it.)
 */
const sqlite = loadNodeSqlite();
const maybe = sqlite ? describe : describe.skip;
const USER = 'TEST0001';
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

maybe('outbox on a SQLite file', () => {
  let dir: string;
  let file: string;
  const opened: { close(): Promise<void> | undefined }[] = [];

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-outbox-'));
    file = path.join(dir, 'outbox.db');
  });
  afterEach(async () => {
    for (const handle of opened.splice(0)) await handle.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** One "run of the app": a fresh connection to the file and a fresh outbox. */
  function openRun(send: (entry: OutboxEntry, context?: SendContext) => Promise<SendResult>, extra: Partial<OutboxOptions> = {}) {
    const clock = createManualClock();
    const db = createSqlDb(createNodeSqliteDriver(sqlite!, file));
    opened.push({ close: async () => db.close?.() });
    const outbox = createOutbox({
      db,
      send,
      now: clock.now,
      isOnline: () => true,
      getHandler: () => undefined,
      getUserId: () => USER,
      timers: clock.timers,
      autoFlush: false,
      ...extra,
    });
    return { outbox, db, clock };
  }

  it('keeps an entry across a restart and sends it once, with the id it was given', async () => {
    const sent: string[] = [];
    const first = openRun(async () => ({ status: 200 }));
    const a = await first.outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/a', body: { n: 1 } });
    const b = await first.outbox.enqueue({
      module: 'exit_pass',
      kind: 'approve',
      method: 'POST',
      path: '/b',
      files: [{ field: 'photo', uri: 'file:///cache/p.jpg', name: 'p.jpg', type: 'image/jpeg' }],
      notBefore: first.clock.now() + 1000,
    });
    await first.db.close?.();

    const second = openRun(async (entry) => {
      sent.push(entry.id);
      return { status: 200 };
    });
    expect((await second.outbox.list()).map((entry) => entry.id)).toEqual([a, b]);
    expect(await second.outbox.pendingCount(USER)).toBe(2);
    second.clock.advance(1000);
    await second.outbox.flush();
    expect(sent).toEqual([a, b]);
    expect(await second.outbox.pendingCount(USER)).toBe(0);
  });

  it('recovers an entry that was in flight when the app died, and repeats it with the same key', async () => {
    const hangs = openRun(() => new Promise<SendResult>(() => undefined));
    const id = await hangs.outbox.enqueue({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/a' });
    void hangs.outbox.flush();
    await settle();
    expect((await hangs.outbox.list({ states: ['sending'] })).map((entry) => entry.id)).toEqual([id]);
    await hangs.db.close?.(); // the app dies here

    const keys: string[] = [];
    const restarted = openRun(async (entry) => {
      keys.push(entry.id);
      return { status: 200 };
    });
    await restarted.outbox.flush();
    expect(keys).toEqual([id]);
    expect(await restarted.outbox.list({ states: ['done'] })).toHaveLength(1);
  });

  it('keeps creation order when the phone clock jumps back', async () => {
    const first = openRun(async () => ({ status: 200 }), { now: () => 5000 });
    const a = await first.outbox.enqueue({ module: 'm', kind: 'k', method: 'POST', path: '/a' });
    await first.db.close?.();
    const second = openRun(async () => ({ status: 200 }), { now: () => 1000 }); // the clock went back
    const b = await second.outbox.enqueue({ module: 'm', kind: 'k', method: 'POST', path: '/b' });

    const order: string[] = [];
    const third = openRun(async (entry) => {
      order.push(entry.id);
      return { status: 200 };
    });
    await third.outbox.flush();
    expect(order).toEqual([a, b]);
  });

  it('keeps retry state across a restart', async () => {
    const failing = openRun(async () => ({ status: 503, error: { code: 'busy' } }));
    const id = await failing.outbox.enqueue({ module: 'm', kind: 'k', method: 'POST', path: '/a' });
    await failing.outbox.flush();
    const [stored] = await failing.outbox.list();
    expect(stored).toMatchObject({ id, attempts: 1, state: 'pending', lastError: '503 busy', nextAt: failing.clock.now() + 2000 });
    await failing.db.close?.();

    const keys: string[] = [];
    const later = openRun(async (entry) => {
      keys.push(`${entry.id}#${entry.attempts}`);
      return { status: 200 };
    });
    await later.outbox.flush();
    expect(keys).toEqual([]); // the clock of this run is the same instant: the 2 s have not passed
    later.clock.advance(2000);
    await later.outbox.flush();
    expect(keys).toEqual([`${id}#2`]);
  });
});
