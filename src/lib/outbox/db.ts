import { openDatabaseAsync } from 'expo-sqlite';

import type { Db, OutboxRow } from './types';

export const OUTBOX_DB_NAME = 'coraflow-outbox.db';

type SqlValue = string | number | null;

/** The part of expo-sqlite's `SQLiteDatabase` the outbox uses. Tests can drive the same SQL with another engine. */
export interface SqlDriver {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlValue[]): Promise<{ changes: number }>;
  getAllAsync<T>(source: string, params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(source: string, params: SqlValue[]): Promise<T | null>;
  closeAsync?(): Promise<void>;
}

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  module TEXT NOT NULL,
  kind TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  body TEXT,
  files TEXT,
  depends_on TEXT,
  not_before INTEGER,
  created_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER,
  state TEXT NOT NULL,
  last_error TEXT
);`;

const COLUMNS = [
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
] as const satisfies readonly (keyof OutboxRow)[];

const COLUMN_SET = new Set<string>(COLUMNS);
const REMOVE_CHUNK = 200;

/**
 * The outbox storage on SQL. Rows come back in insert order (`rowid`), not by `created_at`, so a phone clock that
 * jumps back cannot reorder the queue.
 */
export function createSqlDb(driver: SqlDriver): Db {
  return {
    async init() {
      await driver.execAsync(`PRAGMA journal_mode = WAL;${CREATE_TABLE}`);
    },

    async insert(row) {
      const marks = COLUMNS.map(() => '?').join(', ');
      await driver.runAsync(
        `INSERT INTO outbox (${COLUMNS.join(', ')}) VALUES (${marks})`,
        COLUMNS.map((column) => row[column] ?? null),
      );
    },

    async update(id, patch) {
      const entries = Object.entries(patch).filter(([column]) => column !== 'id');
      if (entries.length === 0) return (await driver.getFirstAsync('SELECT id FROM outbox WHERE id = ?', [id])) !== null;
      for (const [column] of entries) {
        if (!COLUMN_SET.has(column)) throw new Error(`outbox: unknown column ${column}`);
      }
      const assignments = entries.map(([column]) => `${column} = ?`).join(', ');
      const params = entries.map(([, value]) => (value === undefined ? null : (value as SqlValue)));
      const result = await driver.runAsync(`UPDATE outbox SET ${assignments} WHERE id = ?`, [...params, id]);
      return result.changes > 0;
    },

    get(id) {
      return driver.getFirstAsync<OutboxRow>('SELECT * FROM outbox WHERE id = ?', [id]);
    },

    all() {
      return driver.getAllAsync<OutboxRow>('SELECT * FROM outbox ORDER BY rowid', []);
    },

    async remove(ids) {
      let removed = 0;
      for (let start = 0; start < ids.length; start += REMOVE_CHUNK) {
        const chunk = ids.slice(start, start + REMOVE_CHUNK);
        const marks = chunk.map(() => '?').join(', ');
        removed += (await driver.runAsync(`DELETE FROM outbox WHERE id IN (${marks})`, chunk)).changes;
      }
      return removed;
    },

    async close() {
      await driver.closeAsync?.();
    },
  };
}

/**
 * The real storage: a SQLite file next to the app's other private data. Opening is lazy and happens once, so the
 * shell can build the outbox at module load.
 */
export function createExpoDb(name: string = OUTBOX_DB_NAME): Db {
  let opened: Promise<Db> | null = null;
  const open = (): Promise<Db> => {
    if (!opened) {
      opened = openDatabaseAsync(name).then(async (sqlite) => {
        const db = createSqlDb(sqlite);
        await db.init();
        return db;
      });
      // A failed open is tried again on the next call instead of staying failed for the whole session.
      opened.catch(() => {
        opened = null;
      });
    }
    return opened;
  };

  return {
    async init() {
      await open();
    },
    async insert(row) {
      return (await open()).insert(row);
    },
    async update(id, patch) {
      return (await open()).update(id, patch);
    },
    async get(id) {
      return (await open()).get(id);
    },
    async all() {
      return (await open()).all();
    },
    async remove(ids) {
      return (await open()).remove(ids);
    },
    async close() {
      if (!opened) return;
      const db = await opened;
      opened = null;
      await db.close?.();
    },
  };
}
