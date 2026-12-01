import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createExpoDb, createSqlDb } from '../db';
import { createMemoryDb, createMemoryStore } from '../memoryDb';
import { createNodeSqliteDriver, loadNodeSqlite } from '../testing/nodeSqlite';
import type { Db, OutboxRow } from '../types';

const sqlite = loadNodeSqlite();

const row = (id: string, extra: Partial<OutboxRow> = {}): OutboxRow => ({
  id,
  user_id: 'TEST0001',
  module: 'exit_pass',
  kind: 'approve',
  method: 'POST',
  path: '/exit-passes/1/approve',
  body: '{"note":"ok"}',
  files: null,
  depends_on: null,
  not_before: null,
  created_at: 1_700_000_000_000,
  attempts: 0,
  next_at: null,
  state: 'pending',
  last_error: null,
  ...extra,
});

const implementations: [string, () => Db][] = [['memory database', () => createMemoryDb()]];
if (sqlite) {
  implementations.push(['SQL (Node SQLite)', () => createSqlDb(createNodeSqliteDriver(sqlite))]);
}

describe('Node SQLite availability', () => {
  it('is present on the Node version this project pins, so the real SQL is exercised', () => {
    expect(sqlite).not.toBeNull();
  });
});

describe.each(implementations)('Db contract: %s', (_name, make) => {
  let db: Db;
  beforeEach(async () => {
    db = make();
    await db.init();
  });

  it('starts empty and init can be repeated', async () => {
    await db.init();
    expect(await db.all()).toEqual([]);
    expect(await db.get('missing')).toBeNull();
  });

  it('stores a row and reads it back unchanged', async () => {
    const full = row('a', {
      files: '[{"field":"photo","uri":"file:///a.jpg","name":"a.jpg","type":"image/jpeg"}]',
      depends_on: 'z',
      not_before: 5,
      next_at: 9,
      last_error: '503 busy',
      attempts: 3,
      state: 'sending',
    });
    await db.insert(full);
    expect(await db.get('a')).toEqual(full);
    expect(await db.all()).toEqual([full]);
  });

  it('refuses a second row with the same id', async () => {
    await db.insert(row('a'));
    await expect(db.insert(row('a'))).rejects.toBeTruthy();
  });

  it('returns rows in the order they were inserted, whatever created_at says', async () => {
    await db.insert(row('first', { created_at: 3000 }));
    await db.insert(row('second', { created_at: 1000 }));
    await db.insert(row('third', { created_at: 2000 }));
    expect((await db.all()).map((r) => r.id)).toEqual(['first', 'second', 'third']);
  });

  it('keeps insert order after deleting a row from the middle and inserting again', async () => {
    await db.insert(row('a'));
    await db.insert(row('b'));
    await db.insert(row('c'));
    await db.remove(['b']);
    await db.insert(row('d'));
    expect((await db.all()).map((r) => r.id)).toEqual(['a', 'c', 'd']);
  });

  it('updates some columns, including back to null', async () => {
    await db.insert(row('a', { next_at: 50, last_error: 'x' }));
    expect(await db.update('a', { state: 'sending', attempts: 2, next_at: null, body: null })).toBe(true);
    expect(await db.get('a')).toMatchObject({ state: 'sending', attempts: 2, next_at: null, body: null, last_error: 'x' });
  });

  it('answers false when it updates or removes a row that is not there', async () => {
    expect(await db.update('nope', { state: 'done' })).toBe(false);
    expect(await db.remove(['nope'])).toBe(0);
  });

  it('removes only the named rows and counts them', async () => {
    await db.insert(row('a'));
    await db.insert(row('b'));
    await db.insert(row('c'));
    expect(await db.remove(['a', 'c', 'nope'])).toBe(2);
    expect((await db.all()).map((r) => r.id)).toEqual(['b']);
    expect(await db.remove([])).toBe(0);
  });

  it('removes a long list of ids', async () => {
    const ids = Array.from({ length: 450 }, (_, index) => `id-${index}`);
    for (const id of ids) await db.insert(row(id));
    expect(await db.remove(ids)).toBe(450);
    expect(await db.all()).toEqual([]);
  });

  it('does not let a caller change stored rows through a returned copy', async () => {
    await db.insert(row('a'));
    const copy = (await db.get('a')) as OutboxRow;
    copy.state = 'dead';
    expect((await db.get('a'))?.state).toBe('pending');
  });
});

describe('createSqlDb', () => {
  const maybe = sqlite ? describe : describe.skip;

  maybe('against a SQLite file', () => {
    let dir: string;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coraflow-outbox-'));
    });
    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it('keeps its rows when the file is opened again (an app restart)', async () => {
      const file = path.join(dir, 'outbox.db');
      const first = createSqlDb(createNodeSqliteDriver(sqlite!, file));
      await first.init();
      await first.insert(row('a'));
      await first.insert(row('b', { state: 'sending', attempts: 1 }));
      await first.close?.();

      const second = createSqlDb(createNodeSqliteDriver(sqlite!, file));
      await second.init();
      expect((await second.all()).map((r) => [r.id, r.state, r.attempts])).toEqual([
        ['a', 'pending', 0],
        ['b', 'sending', 1],
      ]);
      await second.close?.();
    });

    it('creates the documented table with the documented columns', async () => {
      const driver = createNodeSqliteDriver(sqlite!, path.join(dir, 'outbox.db'));
      await createSqlDb(driver).init();
      const columns = await driver.getAllAsync<{ name: string; type: string; pk: number }>(
        "SELECT name, type, pk FROM pragma_table_info('outbox')",
        [],
      );
      expect(columns.map((c) => c.name)).toEqual([
        'id',
        'user_id',
        'module',
        'kind',
        'method',
        'path',
        'body',
        'files',
        'depends_on',
        'not_before',
        'created_at',
        'attempts',
        'next_at',
        'state',
        'last_error',
      ]);
      expect(columns.find((c) => c.name === 'id')).toMatchObject({ type: 'TEXT', pk: 1 });
      expect(columns.find((c) => c.name === 'not_before')?.type).toBe('INTEGER');
      await driver.closeAsync?.();
    });
  });

  it('refuses to update a column that does not exist', async () => {
    const calls: string[] = [];
    const db = createSqlDb({
      execAsync: async () => undefined,
      runAsync: async (source) => {
        calls.push(source);
        return { changes: 1 };
      },
      getAllAsync: async () => [],
      getFirstAsync: async () => null,
    });
    await expect(db.update('a', { ['bogus; DROP TABLE outbox' as 'state']: 'x' as never })).rejects.toThrow(/unknown column/);
    expect(calls).toEqual([]);
  });
});

describe('createMemoryDb', () => {
  it('shares its rows between two databases on one store, like a restart of the app', async () => {
    const store = createMemoryStore();
    const first = createMemoryDb(store);
    await first.insert(row('a'));
    const second = createMemoryDb(store);
    expect((await second.all()).map((r) => r.id)).toEqual(['a']);
  });
});

describe('createExpoDb', () => {
  it('opens expo-sqlite lazily, only once, and talks SQL to it', async () => {
    const sqliteModule = jest.requireMock('expo-sqlite') as { openDatabaseAsync: jest.Mock };
    const fake = {
      execAsync: jest.fn(async () => undefined),
      runAsync: jest.fn(async () => ({ changes: 1 })),
      getAllAsync: jest.fn(async () => []),
      getFirstAsync: jest.fn(async () => null),
      closeAsync: jest.fn(async () => undefined),
    };
    sqliteModule.openDatabaseAsync.mockResolvedValueOnce(fake);

    const db = createExpoDb('test-outbox.db');
    expect(sqliteModule.openDatabaseAsync).not.toHaveBeenCalled();

    await db.insert(row('a'));
    await db.all();
    expect(sqliteModule.openDatabaseAsync).toHaveBeenCalledTimes(1);
    expect(sqliteModule.openDatabaseAsync).toHaveBeenCalledWith('test-outbox.db');
    expect((fake.execAsync.mock.calls as unknown as [string][])[0][0]).toContain('CREATE TABLE IF NOT EXISTS outbox');
    const statements = (fake.runAsync.mock.calls as unknown as [string][]).map(([sql]) => sql);
    expect(statements.some((sql) => sql.startsWith('INSERT INTO outbox'))).toBe(true);

    await db.close?.();
    expect(fake.closeAsync).toHaveBeenCalledTimes(1);
  });

  it('tries to open again after a failure', async () => {
    const sqliteModule = jest.requireMock('expo-sqlite') as { openDatabaseAsync: jest.Mock };
    sqliteModule.openDatabaseAsync.mockRejectedValueOnce(new Error('disk full'));
    const db = createExpoDb('retry-outbox.db');
    await expect(db.init()).rejects.toThrow('disk full');
    await expect(db.init()).resolves.toBeUndefined();
    expect(sqliteModule.openDatabaseAsync).toHaveBeenCalledTimes(2);
  });
});
