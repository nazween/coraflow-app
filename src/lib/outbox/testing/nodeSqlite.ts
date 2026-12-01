import type { SqlDriver } from '../db';

type NodeSqlite = typeof import('node:sqlite');

/**
 * Node's built-in SQLite, used by the tests to run the outbox's real SQL without a phone. Loaded through
 * `process.getBuiltinModule` because Jest 29 cannot resolve the `node:sqlite` specifier. Answers null where the
 * running Node has no SQLite (before Node 22.5).
 */
export function loadNodeSqlite(): NodeSqlite | null {
  const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  if (typeof getBuiltin !== 'function') return null;
  try {
    return (getBuiltin.call(process, 'node:sqlite') as NodeSqlite | undefined) ?? null;
  } catch {
    return null;
  }
}

/** A `SqlDriver` over a Node SQLite database file (or `:memory:`). */
export function createNodeSqliteDriver(sqlite: NodeSqlite, file = ':memory:'): SqlDriver {
  const db = new sqlite.DatabaseSync(file);
  let closed = false;
  return {
    async execAsync(source) {
      db.exec(source);
    },
    async runAsync(source, params) {
      const result = db.prepare(source).run(...params);
      return { changes: Number(result.changes) };
    },
    async getAllAsync<T>(source: string, params: (string | number | null)[]) {
      return db.prepare(source).all(...params).map((row) => ({ ...row })) as T[];
    },
    async getFirstAsync<T>(source: string, params: (string | number | null)[]) {
      const row = db.prepare(source).get(...params);
      return (row ? { ...row } : null) as T | null;
    },
    async closeAsync() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}
