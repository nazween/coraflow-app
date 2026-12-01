import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import {
  defaultShouldDehydrateQuery,
  type DehydrateOptions,
  type QueryClient,
  type QueryKey,
  type QueryMeta,
} from '@tanstack/react-query';
import type { AsyncStorage as PersistStorage, PersistedClient, Persister } from '@tanstack/react-query-persist-client';

import { env } from '@/env';

import { dropPendingInvalidations } from './invalidate';

/** AsyncStorage key of the one blob that holds the cache. */
export const PERSIST_KEY = 'coraflow.query-cache';

/**
 * A write that was already queued when a test finished must not land in the next test's storage.
 * `discardPendingQueryPersists` advances this. Each save is stamped with the epoch it was queued in (per save, not
 * per module, so another persister queuing a save after the boundary cannot carry an old save through), and a save
 * from an older epoch is dropped when its turn comes. It never moves outside tests.
 */
let persistEpoch = 0;

/** Drops query-cache writes that were queued before this call. Tests call it between cases. */
export function discardPendingQueryPersists(): void {
  persistEpoch += 1;
}

/** A saved cache older than this is thrown away on start (plan 9.4). */
export const PERSIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** The cache is written to disk at most once a second. */
export const PERSIST_THROTTLE_MS = 1_000;

/**
 * Upper size of the blob in characters. Android cannot read a single AsyncStorage row of more than about 2 MB,
 * so a larger cache would be saved and then be unreadable. Past this size the oldest queries are dropped.
 */
export const MAX_PERSISTED_CHARS = 1_500_000;

/** How many times a failed save is retried with a smaller cache. */
const MAX_SAVE_SHRINKS = 6;

/**
 * Modules whose data never goes to disk, whatever the caller passes in: Guest ID holds the identity papers of
 * guests (plan 9.3). Modules with `persist: false` in their manifest are passed in as `noPersistModules`.
 */
export const ALWAYS_NO_PERSIST: readonly string[] = ['guest_id'];

export interface CreatePersisterOptions {
  /** The signed-in user (the `users.id`), or null when nobody is signed in. Nothing is saved or restored then. */
  getUserId: () => string | number | null | undefined;
  /**
   * True while the phone is in shared-device mode: nothing is saved or restored, and the saved blob is deleted.
   * Answer a real boolean synchronously; anything else (undefined while a flag loads) blocks saving and restoring
   * without deleting the blob.
   */
  isSharedDevice: () => boolean;
  /** Module ids (the first part of a query key) that are never persisted: the modules with `persist: false`. */
  noPersistModules: Iterable<string>;
  /** The app version, part of the buster. Defaults to the version in the Expo config. */
  appVersion?: string;
  /** Where the blob goes. Defaults to AsyncStorage; `null` turns persistence off. */
  storage?: PersistStorage | null;
  key?: string;
  throttleTime?: number;
}

/** The options PersistQueryClientProvider and persistQueryClient* take. */
export interface QueryPersistOptions {
  persister: Persister;
  maxAge: number;
  buster: string;
  dehydrateOptions: DehydrateOptions;
}

export interface QueryPersistence {
  /** Saves, restores and removes the blob. All the rules below are applied inside it. */
  readonly persister: Persister;
  /** `shouldDehydrateQuery` keeps no-persist modules, `meta.persist: false` and unfinished queries out of the blob. */
  readonly dehydrateOptions: DehydrateOptions;
  readonly maxAge: number;
  /** `<appVersion>:<userId>`, read when asked, so it follows the signed-in user. */
  readonly buster: string;
  /** All options for persistQueryClient*, with the buster of this moment. */
  readonly persistOptions: QueryPersistOptions;
  /** False while the phone is shared or nobody is signed in: then nothing is read from or written to disk. */
  canPersist(): boolean;
  /** Whether a cached result may go to disk, judged by its key and meta. */
  isPersistable(queryKey: QueryKey, meta?: QueryMeta): boolean;
}

// A save that is dropped on purpose (the user signed out, or the cache was cleared after it was queued).
const SKIPPED = Symbol('coraflow.query.skippedSave');

function skipSave(): never {
  throw Object.assign(new Error('Query cache save skipped'), { [SKIPPED]: true });
}

function wasSkipped(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as Record<symbol, unknown>)[SKIPPED] === true;
}

/** Drops the oldest quarter of the cached queries, so a save that failed for size gets another chance. */
function dropOldestQuarter(client: PersistedClient): PersistedClient | undefined {
  const { queries, mutations } = client.clientState;
  if (queries.length === 0) return undefined;
  const oldest = [...queries].sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt);
  const dropped = new Set(oldest.slice(0, Math.max(1, Math.ceil(oldest.length / 4))));
  return { ...client, clientState: { mutations, queries: queries.filter((query) => !dropped.has(query)) } };
}

/**
 * Builds the persister of the query cache (plan 9.4).
 *
 * Rules, all enforced here so no screen has to remember them:
 * - A query is saved only when it succeeded, its key starts with a module id that is not in the no-persist set,
 *   and its `meta.persist` is not `false`. A key that does not start with a non-empty string cannot be tied to a
 *   module, so it is not saved either.
 * - Paused mutations are never saved: writes live in the outbox, and a mutation carries the form data.
 * - While `isSharedDevice()` is true, or nobody is signed in, nothing is saved. In shared-device mode a blob that
 *   an earlier session left behind is deleted instead of restored. An answer that is not a boolean blocks saving
 *   and restoring but deletes nothing.
 * - A restore whose read was overtaken by a removal, a user change or the switch to shared-device mode hydrates
 *   nothing.
 * - The buster is `<appVersion>:<userId>`: another user, or another app version, never sees this blob.
 * - A save that was queued before `removeClient()` ran, or before the user signed out, is dropped when its turn
 *   comes, so a cleared cache cannot come back from a late write.
 */
export function createPersister(options: CreatePersisterOptions): QueryPersistence {
  const blocked = new Set<string>([...ALWAYS_NO_PERSIST, ...options.noPersistModules]);
  const appVersion = options.appVersion ?? env.appVersion;
  const storage = options.storage === undefined ? AsyncStorage : options.storage;

  // Fail closed: a callback that throws, or answers something other than a boolean, must never let data reach the
  // disk or come back from it. A failing getUserId() counts as "nobody signed in".
  const currentUser = (): string | null => {
    try {
      const id = options.getUserId();
      if (id === null || id === undefined) return null;
      const text = String(id).trim();
      return text === '' ? null : text;
    } catch {
      return null;
    }
  };
  // 'unknown' covers a callback that throws or answers anything but a boolean (a flag still loading, a Promise).
  // It blocks every read and write like 'shared', but does not delete the saved blob: only a real `true` does that,
  // so a flag that is briefly undefined at start does not cost the offline cache on every launch.
  const deviceMode = (): 'shared' | 'private' | 'unknown' => {
    try {
      const answer: unknown = options.isSharedDevice();
      if (answer === true) return 'shared';
      return answer === false ? 'private' : 'unknown';
    } catch {
      return 'unknown';
    }
  };
  const sharedDevice = (): boolean => deviceMode() !== 'private';
  const canPersist = (): boolean => !sharedDevice() && currentUser() !== null;
  const currentBuster = (): string => `${appVersion}:${currentUser() ?? ''}`;

  const isPersistable = (queryKey: QueryKey, meta?: QueryMeta): boolean => {
    const module = queryKey[0];
    if (typeof module !== 'string' || module === '' || blocked.has(module)) return false;
    return meta?.persist !== false;
  };

  // Every save is stamped with the generation it was queued in; removeClient() starts a new generation.
  let generation = 0;
  const queuedIn = new WeakMap<PersistedClient, number>();
  // The test epoch each save was queued in (see persistEpoch).
  const queuedInEpoch = new WeakMap<PersistedClient, number>();
  let wipedForSharedDevice = false;

  // The generation of the text that was serialized last. The persister serializes and then writes one microtask
  // later, and only one save runs at a time, so the write can check that no removal came in between.
  let serializedIn = -1;
  // The test epoch of the save that was serialized last, checked again by the write for the same reason.
  let serializedEpoch = -1;
  const guardedStorage: PersistStorage | null =
    storage === null
      ? null
      : {
          getItem: (key) => storage.getItem(key),
          removeItem: (key) => storage.removeItem(key),
          setItem: async (key, value) => {
            const epoch = serializedEpoch;
            // A removal (or a sign-out) that happened after serializing wins: the late write is dropped.
            // So does a test boundary: the queued write belongs to the test that finished.
            if (serializedIn !== generation || !canPersist() || epoch !== persistEpoch) return;
            await storage.setItem(key, value);
            if (epoch !== persistEpoch) await storage.removeItem(key);
          },
        };

  const base = createAsyncStoragePersister({
    storage: guardedStorage,
    key: options.key ?? PERSIST_KEY,
    throttleTime: options.throttleTime ?? PERSIST_THROTTLE_MS,
    // Runs when the write happens, which can be a second after it was queued.
    serialize: (client) => {
      const epoch = queuedInEpoch.get(client);
      if (queuedIn.get(client) !== generation || !canPersist() || epoch !== persistEpoch) skipSave();
      const text = JSON.stringify(client);
      if (text.length > MAX_PERSISTED_CHARS) throw new Error('The query cache is too large to save');
      serializedIn = generation;
      serializedEpoch = epoch ?? -1;
      return text;
    },
    retry: ({ persistedClient, error, errorCount }) => {
      if (wasSkipped(error) || errorCount > MAX_SAVE_SHRINKS) return undefined;
      const smaller = dropOldestQuarter(persistedClient);
      const stamp = queuedIn.get(persistedClient);
      const epoch = queuedInEpoch.get(persistedClient);
      if (smaller && stamp !== undefined) queuedIn.set(smaller, stamp);
      if (smaller && epoch !== undefined) queuedInEpoch.set(smaller, epoch);
      return smaller;
    },
  });

  const persister: Persister = {
    persistClient: (client) => {
      const mode = deviceMode();
      if (mode === 'unknown') return;
      if (mode === 'shared') {
        // Delete what an earlier, non-shared session may have left, once.
        if (wipedForSharedDevice) return;
        wipedForSharedDevice = true;
        return persister.removeClient();
      }
      wipedForSharedDevice = false;
      if (currentUser() === null) return;
      // The stamped object is the one the persister serializes later.
      const stamped: PersistedClient = { ...client, buster: currentBuster() };
      queuedIn.set(stamped, generation);
      queuedInEpoch.set(stamped, persistEpoch);
      return base.persistClient(stamped);
    },

    restoreClient: async () => {
      const mode = deviceMode();
      if (mode === 'shared') {
        await persister.removeClient();
        return undefined;
      }
      // The flag is not known yet: neither restore nor delete. The provider tries again once it is.
      if (mode === 'unknown') return undefined;
      // Nobody is known yet: leave the blob for the user who signs in next. Their buster decides whether it is theirs.
      const user = currentUser();
      if (user === null) return undefined;

      // The read can take a while (AsyncStorage at app start). Whatever happened meanwhile wins over what was read:
      // a clearAll()/removeClient() (new generation), another user or a sign-out, or the switch to shared-device
      // mode. Returning the blob then would put the wiped user's data back into memory, because the buster the
      // caller compares against was taken before the read.
      const startedIn = generation;
      const stored = await base.restoreClient();
      const modeAfter = deviceMode();
      if (modeAfter === 'shared') {
        await persister.removeClient();
        return undefined;
      }
      if (startedIn !== generation || modeAfter !== 'private' || currentUser() !== user) return undefined;
      if (!stored) return undefined;
      const state = stored.clientState;
      if (!state || !Array.isArray(state.queries)) throw new Error('The saved query cache is malformed');
      return {
        ...stored,
        // Defence in depth: whatever an older build or another no-persist list let onto the disk, drop it now.
        // Mutations are never restored: a resumed mutation would send an old form again.
        clientState: { mutations: [], queries: state.queries.filter((q) => isPersistable(q.queryKey, q.meta)) },
      };
    },

    removeClient: async () => {
      // Saves queued so far must not write after the removal.
      generation += 1;
      await base.removeClient();
    },
  };

  const dehydrateOptions: DehydrateOptions = {
    shouldDehydrateQuery: (query) =>
      canPersist() && defaultShouldDehydrateQuery(query) && isPersistable(query.queryKey, query.meta),
    shouldDehydrateMutation: () => false,
  };

  return {
    persister,
    dehydrateOptions,
    maxAge: PERSIST_MAX_AGE_MS,
    get buster() {
      return currentBuster();
    },
    get persistOptions() {
      return { persister, maxAge: PERSIST_MAX_AGE_MS, buster: currentBuster(), dehydrateOptions };
    },
    canPersist,
    isPersistable,
  };
}

// The persister that belongs to each client, so that clearAll(client) can remove the blob.
const persisters = new WeakMap<QueryClient, Persister>();

/** Tells clearAll(client) which persister holds the blob of this client. QueryProvider does this. */
export function attachPersister(client: QueryClient, persister: Persister): void {
  persisters.set(client, persister);
}

/**
 * Sign-out and "End shift" (plan 9.4): cancels running queries, empties the in-memory cache and deletes the blob
 * on disk. Pass `persister` only for a client that QueryProvider did not set up. A client that has no persister at
 * all still has the default blob (PERSIST_KEY in AsyncStorage) deleted, so a shared phone never keeps it.
 *
 * It rejects when the blob could not be deleted; the in-memory cache is gone by then and no late save can
 * recreate the blob, but the caller should know that the disk still holds data.
 */
export async function clearAll(client: QueryClient, persister?: Persister): Promise<void> {
  dropPendingInvalidations(client);
  await client.cancelQueries();
  client.clear();
  const owner = persister ?? persisters.get(client);
  if (owner) await owner.removeClient();
  else await AsyncStorage.removeItem(PERSIST_KEY);
}
