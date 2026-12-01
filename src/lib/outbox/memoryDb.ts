import type { Db, OutboxRow } from './types';

/** The rows of a memory database. Two `createMemoryDb(store)` calls on one store stand for a restart of the app. */
export interface MemoryStore {
  rows: OutboxRow[];
}

export function createMemoryStore(): MemoryStore {
  return { rows: [] };
}

/**
 * An in-memory `Db` for tests of the outbox and of the modules that use it. Rows are copied on the way in and
 * out, like a real database, so a test cannot change a stored row by accident.
 */
export function createMemoryDb(store: MemoryStore = createMemoryStore()): Db & { store: MemoryStore } {
  return {
    store,
    async init() {},
    async insert(row) {
      if (store.rows.some((existing) => existing.id === row.id)) throw new Error(`outbox: duplicate id ${row.id}`);
      store.rows.push({ ...row });
    },
    async update(id, patch) {
      const index = store.rows.findIndex((row) => row.id === id);
      if (index < 0) return false;
      store.rows[index] = { ...store.rows[index], ...patch };
      return true;
    },
    async get(id) {
      const row = store.rows.find((existing) => existing.id === id);
      return row ? { ...row } : null;
    },
    async all() {
      return store.rows.map((row) => ({ ...row }));
    },
    async remove(ids) {
      const doomed = new Set(ids);
      const before = store.rows.length;
      store.rows = store.rows.filter((row) => !doomed.has(row.id));
      return before - store.rows.length;
    },
  };
}
