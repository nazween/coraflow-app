import AsyncStorage from '@react-native-async-storage/async-storage';
import { dehydrate, QueryClient, type QueryKey, type QueryMeta } from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSave,
  type PersistedClient,
} from '@tanstack/react-query-persist-client';

import { env } from '@/env';

import { invalidateForNotice } from '../invalidate';
import {
  ALWAYS_NO_PERSIST,
  attachPersister,
  clearAll,
  createPersister,
  MAX_PERSISTED_CHARS,
  PERSIST_KEY,
  PERSIST_MAX_AGE_MS,
  type CreatePersisterOptions,
} from '../persist';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: jest.fn(async (key: string) => map.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      map.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      map.delete(key);
    }),
  };
}

function setup(overrides: Partial<CreatePersisterOptions> = {}) {
  const storage = memoryStorage();
  const state: { user: string | number | null; shared: boolean } = { user: 42, shared: false };
  const persistence = createPersister({
    getUserId: () => state.user,
    isSharedDevice: () => state.shared,
    noPersistModules: ['attendance'],
    appVersion: '3.0.0',
    storage,
    throttleTime: 0,
    ...overrides,
  });
  return { storage, state, persistence };
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });

async function seed(client: QueryClient, queryKey: QueryKey, data: unknown, meta?: QueryMeta) {
  await client.fetchQuery({ queryKey, queryFn: async () => data, meta });
}

const blobOf = (storage: ReturnType<typeof memoryStorage>) =>
  JSON.parse(storage.map.get(PERSIST_KEY) as string) as PersistedClient;

describe('which queries are dehydrated', () => {
  let client: QueryClient;
  beforeEach(() => {
    client = newClient();
  });
  afterEach(() => client.clear());

  const persistedKeys = (persistence: ReturnType<typeof setup>['persistence']) =>
    dehydrate(client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);

  it('keeps finished queries of ordinary modules', async () => {
    const { persistence } = setup();
    await seed(client, ['feed', 'list'], [1, 2]);
    await seed(client, ['exit_pass', 'detail', 3], { id: 3 });
    expect(persistedKeys(persistence)).toEqual([
      ['feed', 'list'],
      ['exit_pass', 'detail', 3],
    ]);
  });

  it('never dehydrates a module in the no-persist set', async () => {
    const { persistence } = setup({ noPersistModules: new Set(['attendance', 'hr_secret']) });
    await seed(client, ['attendance', 'list'], []);
    await seed(client, ['hr_secret', 'detail', 1], {});
    await seed(client, ['feed', 'list'], []);
    expect(persistedKeys(persistence)).toEqual([['feed', 'list']]);
  });

  it('never dehydrates Guest ID, even if the caller forgot to list it', async () => {
    const { persistence } = setup({ noPersistModules: [] });
    expect(ALWAYS_NO_PERSIST).toContain('guest_id');
    await seed(client, ['guest_id', 'list'], []);
    await seed(client, ['guest_id', 'detail', 9], {});
    await seed(client, ['feed', 'list'], []);
    expect(persistedKeys(persistence)).toEqual([['feed', 'list']]);
  });

  it('never dehydrates a query whose meta.persist is false', async () => {
    const { persistence } = setup();
    await seed(client, ['feed', 'secret'], {}, { persist: false });
    await seed(client, ['feed', 'public'], {}, { persist: true });
    await seed(client, ['feed', 'other'], {}, { something: 'else' });
    expect(persistedKeys(persistence)).toEqual([
      ['feed', 'public'],
      ['feed', 'other'],
    ]);
  });

  it('keeps out queries that are still loading or that failed', async () => {
    const { persistence } = setup();
    void client.prefetchQuery({ queryKey: ['feed', 'slow'], queryFn: () => new Promise(() => {}) });
    await client
      .fetchQuery({
        queryKey: ['feed', 'broken'],
        queryFn: async () => {
          throw new Error('nope');
        },
      })
      .catch(() => {});
    await seed(client, ['feed', 'done'], 1);
    expect(persistedKeys(persistence)).toEqual([['feed', 'done']]);
  });

  it('keeps out a key that does not start with a module id', async () => {
    const { persistence } = setup();
    await seed(client, [], 1);
    await seed(client, [''], 1);
    await seed(client, [5, 'list'], 1);
    await seed(client, [{ module: 'feed' }], 1);
    expect(persistedKeys(persistence)).toEqual([]);
  });

  it('never dehydrates a mutation', () => {
    const { persistence } = setup();
    const mutation = client.getMutationCache().build<unknown, Error, unknown, unknown>(client, {
      mutationFn: async () => 1,
      // No garbage-collection timer: it would keep the Jest worker from exiting.
      gcTime: Infinity,
    });
    expect(persistence.dehydrateOptions.shouldDehydrateMutation?.(mutation)).toBe(false);
    expect(dehydrate(client, persistence.dehydrateOptions).mutations).toEqual([]);
  });

  it('exposes the same decision for a key and meta', () => {
    const { persistence } = setup();
    expect(persistence.isPersistable(['feed', 'list'])).toBe(true);
    expect(persistence.isPersistable(['attendance', 'list'])).toBe(false);
    expect(persistence.isPersistable(['guest_id'])).toBe(false);
    expect(persistence.isPersistable(['feed'], { persist: false })).toBe(false);
  });
});

describe('shared device and signed-out phones', () => {
  let client: QueryClient;
  beforeEach(() => {
    client = newClient();
  });
  afterEach(() => client.clear());

  it('dehydrates nothing while isSharedDevice() is true, and everything again when it turns false', async () => {
    const { persistence, state } = setup();
    await seed(client, ['feed', 'list'], [1]);

    state.shared = true;
    expect(persistence.canPersist()).toBe(false);
    expect(dehydrate(client, persistence.dehydrateOptions).queries).toEqual([]);

    state.shared = false;
    expect(persistence.canPersist()).toBe(true);
    expect(dehydrate(client, persistence.dehydrateOptions).queries).toHaveLength(1);
  });

  it('writes nothing to storage while isSharedDevice() is true', async () => {
    const { persistence, state, storage } = setup();
    await seed(client, ['feed', 'list'], [1]);
    state.shared = true;

    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.map.size).toBe(0);
  });

  it('deletes a blob that an earlier session left, once, instead of restoring it', async () => {
    const { persistence, state, storage } = setup();
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    expect(storage.map.has(PERSIST_KEY)).toBe(true);

    state.shared = true;
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    expect(storage.map.has(PERSIST_KEY)).toBe(false);
    expect(storage.removeItem).toHaveBeenCalledTimes(1);

    // A blob that shows up again is deleted when the app starts, never read.
    storage.map.set(PERSIST_KEY, JSON.stringify({ timestamp: Date.now(), buster: '3.0.0:42', clientState: { mutations: [], queries: [] } }));
    await expect(persistence.persister.restoreClient()).resolves.toBeUndefined();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('writes nothing while nobody is signed in, and leaves the saved blob for the next user', async () => {
    const { persistence, state, storage } = setup();
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    const saved = storage.map.get(PERSIST_KEY);

    state.user = null;
    await seed(client, ['feed', 'other'], [2]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    expect(storage.map.get(PERSIST_KEY)).toBe(saved);
    expect(dehydrate(client, persistence.dehydrateOptions).queries).toEqual([]);

    await expect(persistence.persister.restoreClient()).resolves.toBeUndefined();
    expect(storage.map.get(PERSIST_KEY)).toBe(saved);
  });

  it('treats a throwing or non-boolean isSharedDevice() as shared, and a throwing getUserId() as signed out', async () => {
    const throwingShared = setup({
      isSharedDevice: () => {
        throw new Error('store not ready');
      },
    });
    await seed(client, ['feed', 'list'], [1]);
    expect(throwingShared.persistence.canPersist()).toBe(false);
    expect(dehydrate(client, throwingShared.persistence.dehydrateOptions).queries).toEqual([]);

    const unknownShared = setup({ isSharedDevice: (() => undefined) as unknown as () => boolean });
    expect(unknownShared.persistence.canPersist()).toBe(false);

    const throwingUser = setup({
      getUserId: () => {
        throw new Error('store not ready');
      },
    });
    expect(throwingUser.persistence.canPersist()).toBe(false);
    expect(throwingUser.persistence.buster).toBe('3.0.0:');
  });
});

describe('an isSharedDevice() that does not answer a boolean', () => {
  it('neither restores nor saves, and keeps the saved blob for when the flag is known', async () => {
    const answer: { value: unknown } = { value: undefined };
    const { persistence, storage } = setup({ isSharedDevice: (() => answer.value) as unknown as () => boolean });
    const client = newClient();
    await seed(client, ['feed', 'list'], ['saved']);
    const blob: PersistedClient = {
      timestamp: Date.now(),
      buster: '3.0.0:42',
      clientState: dehydrate(client, { shouldDehydrateQuery: () => true }),
    };
    const saved = JSON.stringify(blob);
    storage.map.set(PERSIST_KEY, saved);

    await expect(persistence.persister.restoreClient()).resolves.toBeUndefined();
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    answer.value = Promise.resolve(false);
    await expect(persistence.persister.restoreClient()).resolves.toBeUndefined();
    await persistence.persister.persistClient(blob);
    expect(storage.map.get(PERSIST_KEY)).toBe(saved);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();

    answer.value = false;
    const fresh = newClient();
    await persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });
    expect(fresh.getQueryData(['feed', 'list'])).toEqual(['saved']);
    client.clear();
    fresh.clear();
  });
});

describe('a restore whose read is overtaken', () => {
  // Storage whose reads wait until release() is called, like a slow AsyncStorage read at app start.
  function gatedSetup() {
    const ctx = setup();
    const realGet = ctx.storage.getItem.getMockImplementation() as (key: string) => Promise<string | null>;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    ctx.storage.getItem.mockImplementation(async (key: string) => {
      const value = await realGet(key);
      await gate;
      return value;
    });
    return { ...ctx, release: () => release() };
  }

  let fresh: QueryClient;
  beforeEach(async () => {
    fresh = newClient();
  });
  afterEach(() => fresh.clear());

  async function saveBlob(persistence: ReturnType<typeof setup>['persistence']) {
    const source = newClient();
    await seed(source, ['feed', 'list'], ['old rows']);
    await persistQueryClientSave({ queryClient: source, ...persistence.persistOptions });
    source.clear();
  }

  it('hydrates nothing when clearAll ran while the blob was being read', async () => {
    const { persistence, storage, state, release } = gatedSetup();
    await saveBlob(persistence);
    expect(storage.map.has(PERSIST_KEY)).toBe(true);

    const restoring = persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });
    await Promise.resolve();
    await clearAll(fresh, persistence.persister);
    state.user = null;
    release();
    await restoring;

    expect(fresh.getQueryData(['feed', 'list'])).toBeUndefined();
    expect(fresh.getQueryCache().getAll()).toEqual([]);
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('hydrates nothing when clearAll ran but the same user is still signed in', async () => {
    const { persistence, release } = gatedSetup();
    await saveBlob(persistence);

    const restoring = persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });
    await Promise.resolve();
    await clearAll(fresh, persistence.persister);
    release();
    await restoring;

    expect(fresh.getQueryCache().getAll()).toEqual([]);
  });

  it('hydrates nothing when another user signed in while the blob was being read', async () => {
    const { persistence, state, release } = gatedSetup();
    await saveBlob(persistence);

    const restoring = persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });
    await Promise.resolve();
    state.user = 'TEST0002';
    release();
    await restoring;

    expect(fresh.getQueryCache().getAll()).toEqual([]);
  });

  it('hydrates nothing, and deletes the blob, when the phone became shared while the blob was being read', async () => {
    const { persistence, storage, state, release } = gatedSetup();
    await saveBlob(persistence);

    const restoring = persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });
    await Promise.resolve();
    state.shared = true;
    release();
    await restoring;

    expect(fresh.getQueryCache().getAll()).toEqual([]);
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('still restores when nothing changed during the read', async () => {
    const { persistence, release } = gatedSetup();
    await saveBlob(persistence);

    const restoring = persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });
    await Promise.resolve();
    release();
    await restoring;

    expect(fresh.getQueryData(['feed', 'list'])).toEqual(['old rows']);
  });
});

describe('buster and age', () => {
  it('is "<appVersion>:<userId>" and follows the signed-in user', () => {
    const { persistence, state } = setup();
    expect(persistence.buster).toBe('3.0.0:42');
    expect(persistence.persistOptions.buster).toBe('3.0.0:42');

    state.user = 'TEST0001';
    expect(persistence.buster).toBe('3.0.0:TEST0001');

    state.user = null;
    expect(persistence.buster).toBe('3.0.0:');
  });

  it('uses the version of the Expo config when no version is passed', () => {
    const { persistence } = setup({ appVersion: undefined });
    expect(persistence.buster).toBe(`${env.appVersion}:42`);
  });

  it('keeps the saved cache for 24 hours', () => {
    const { persistence } = setup();
    expect(persistence.maxAge).toBe(24 * 60 * 60 * 1000);
    expect(PERSIST_MAX_AGE_MS).toBe(86_400_000);
    expect(persistence.persistOptions.maxAge).toBe(86_400_000);
  });
});

describe('saving and restoring', () => {
  let client: QueryClient;
  let fresh: QueryClient;
  beforeEach(() => {
    client = newClient();
    fresh = newClient();
  });
  afterEach(() => {
    client.clear();
    fresh.clear();
  });

  it('writes one blob with the buster, the finished queries of ordinary modules, and no mutations', async () => {
    const { persistence, storage } = setup();
    await seed(client, ['feed', 'list'], [1, 2]);
    await seed(client, ['attendance', 'list'], ['hidden']);
    await seed(client, ['guest_id', 'list'], ['hidden']);
    await seed(client, ['wifi', 'detail', 1], { code: 'x' }, { persist: false });

    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    const blob = blobOf(storage);
    expect(blob.buster).toBe('3.0.0:42');
    expect(blob.clientState.mutations).toEqual([]);
    expect(blob.clientState.queries.map((query) => query.queryKey)).toEqual([['feed', 'list']]);
    expect(storage.map.get(PERSIST_KEY)).not.toContain('hidden');
  });

  it('stamps the buster of the moment of the save, whatever buster the caller passes', async () => {
    const { persistence, storage } = setup();
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions, buster: 'stale' });
    expect(blobOf(storage).buster).toBe('3.0.0:42');
  });

  it('restores the saved queries into a fresh client for the same user', async () => {
    const { persistence } = setup();
    await seed(client, ['feed', 'list'], [1, 2]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    await persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });

    expect(fresh.getQueryData(['feed', 'list'])).toEqual([1, 2]);
  });

  it('shows another user nothing and deletes the blob', async () => {
    const { persistence, state, storage } = setup();
    await seed(client, ['feed', 'list'], [1, 2]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    state.user = 7;
    await persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });

    expect(fresh.getQueryData(['feed', 'list'])).toBeUndefined();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('drops the blob of an older app version', async () => {
    const { persistence, storage } = setup({ appVersion: '3.0.0' });
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    const upgraded = createPersister({
      getUserId: () => 42,
      isSharedDevice: () => false,
      noPersistModules: [],
      appVersion: '3.1.0',
      storage,
    });
    await persistQueryClientRestore({ queryClient: fresh, ...upgraded.persistOptions });

    expect(fresh.getQueryData(['feed', 'list'])).toBeUndefined();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('drops a blob older than 24 hours', async () => {
    const { persistence, storage } = setup();
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    const blob = blobOf(storage);
    blob.timestamp = Date.now() - PERSIST_MAX_AGE_MS - 60_000;
    storage.map.set(PERSIST_KEY, JSON.stringify(blob));

    await persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });

    expect(fresh.getQueryData(['feed', 'list'])).toBeUndefined();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('filters again on restore: no-persist modules and mutations in an old blob are not hydrated', async () => {
    const { persistence, storage } = setup();
    await seed(client, ['feed', 'list'], ['kept']);
    await seed(client, ['attendance', 'list'], ['dropped']);
    await seed(client, ['guest_id', 'list'], ['dropped']);
    await seed(client, ['feed', 'private'], ['dropped'], { persist: false });
    const everything = dehydrate(client, { shouldDehydrateQuery: () => true });
    const blob: PersistedClient = {
      timestamp: Date.now(),
      buster: '3.0.0:42',
      clientState: {
        queries: everything.queries,
        mutations: [
          {
            mutationKey: ['feed', 'post'],
            scope: undefined,
            state: { variables: { body: 'dropped' } } as never,
          },
        ],
      },
    };
    storage.map.set(PERSIST_KEY, JSON.stringify(blob));

    await persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions });

    expect(fresh.getQueryData(['feed', 'list'])).toEqual(['kept']);
    expect(fresh.getQueryData(['attendance', 'list'])).toBeUndefined();
    expect(fresh.getQueryData(['guest_id', 'list'])).toBeUndefined();
    expect(fresh.getQueryData(['feed', 'private'])).toBeUndefined();
    expect(fresh.getMutationCache().getAll()).toEqual([]);
  });

  it('removes a blob that cannot be read, and starts with an empty cache', async () => {
    const { persistence, storage } = setup();
    storage.map.set(PERSIST_KEY, JSON.stringify({ timestamp: Date.now(), buster: '3.0.0:42' }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(persistQueryClientRestore({ queryClient: fresh, ...persistence.persistOptions })).rejects.toThrow(
      'malformed',
    );

    expect(storage.map.has(PERSIST_KEY)).toBe(false);
    warn.mockRestore();
    error.mockRestore();
  });

  it('uses AsyncStorage when no storage is passed', async () => {
    const { persistence } = setup({ storage: undefined });
    await seed(client, ['feed', 'list'], [1]);

    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    const raw = await AsyncStorage.getItem(PERSIST_KEY);
    expect(raw).toEqual(expect.any(String));
    await persistence.persister.removeClient();
    await expect(AsyncStorage.getItem(PERSIST_KEY)).resolves.toBeNull();
  });

  it('does nothing when persistence is turned off with storage: null', async () => {
    const { persistence } = setup({ storage: null });
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    await expect(persistence.persister.restoreClient()).resolves.toBeUndefined();
  });
});

describe('saves that are queued but not yet written', () => {
  let client: QueryClient;
  beforeEach(() => {
    jest.useFakeTimers();
    client = newClient();
  });
  afterEach(() => {
    client.clear();
    jest.useRealTimers();
  });

  const save = (persistence: ReturnType<typeof setup>['persistence']) =>
    persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

  it('does not write after the blob was removed: a cleared cache cannot come back', async () => {
    const { persistence, storage } = setup({ throttleTime: 1_000 });
    await seed(client, ['feed', 'list'], ['first']);
    await save(persistence);
    expect(storage.setItem).toHaveBeenCalledTimes(1);

    // The second save has to wait for the throttle interval.
    await seed(client, ['feed', 'detail', 1], ['second']);
    const queued = save(persistence);
    await jest.advanceTimersByTimeAsync(10);

    await persistence.persister.removeClient();
    expect(storage.map.has(PERSIST_KEY)).toBe(false);

    await jest.advanceTimersByTimeAsync(5_000);
    await queued;
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('does not write a save that was serialized a moment before the blob was removed', async () => {
    jest.useRealTimers();
    const { persistence, storage } = setup({ throttleTime: 0 });
    await seed(client, ['feed', 'list'], ['first']);

    // The first save of a burst starts at once; the removal comes in the same tick, before the write.
    const saving = save(persistence);
    await persistence.persister.removeClient();
    await saving;

    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('writes again after the removal when the cache changes again', async () => {
    const { persistence, storage } = setup({ throttleTime: 1_000 });
    await seed(client, ['feed', 'list'], ['first']);
    await save(persistence);
    await persistence.persister.removeClient();

    await jest.advanceTimersByTimeAsync(2_000);
    await seed(client, ['feed', 'detail', 1], ['after']);
    const done = save(persistence);
    await jest.advanceTimersByTimeAsync(2_000);
    await done;

    expect(storage.map.has(PERSIST_KEY)).toBe(true);
  });

  it('does not write when the user signed out while the save was waiting', async () => {
    const { persistence, state, storage } = setup({ throttleTime: 1_000 });
    await seed(client, ['feed', 'list'], ['first']);
    await save(persistence);
    expect(storage.setItem).toHaveBeenCalledTimes(1);

    await seed(client, ['feed', 'detail', 1], ['second']);
    const queued = save(persistence);
    await jest.advanceTimersByTimeAsync(10);
    state.user = null;

    await jest.advanceTimersByTimeAsync(5_000);
    await queued;
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it('does not write when the phone became shared while the save was waiting', async () => {
    const { persistence, state, storage } = setup({ throttleTime: 1_000 });
    await seed(client, ['feed', 'list'], ['first']);
    await save(persistence);

    await seed(client, ['feed', 'detail', 1], ['second']);
    const queued = save(persistence);
    await jest.advanceTimersByTimeAsync(10);
    state.shared = true;

    await jest.advanceTimersByTimeAsync(5_000);
    await queued;
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });
});

describe('a cache that is too large', () => {
  it('drops the oldest queries until the blob fits, and keeps the newest', async () => {
    const client = newClient();
    const { persistence, storage } = setup();
    const chunk = 'x'.repeat(400_000);
    for (let i = 0; i < 8; i += 1) {
      client.setQueryData(['feed', 'detail', i], chunk, { updatedAt: 1_000 + i });
    }

    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    const text = storage.map.get(PERSIST_KEY) as string;
    expect(text.length).toBeLessThanOrEqual(MAX_PERSISTED_CHARS);
    const saved = blobOf(storage).clientState.queries.map((query) => query.queryKey[2]);
    expect(saved.length).toBeGreaterThan(0);
    expect(saved).toContain(7);
    expect(saved).not.toContain(0);
    client.clear();
  });

  it('saves an empty cache, without throwing, when even one query is too large', async () => {
    const client = newClient();
    const { persistence, storage } = setup();
    client.setQueryData(['feed', 'detail', 1], 'x'.repeat(MAX_PERSISTED_CHARS + 10));

    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    expect(blobOf(storage).clientState.queries).toEqual([]);
    client.clear();
  });
});

describe('clearAll', () => {
  let client: QueryClient;
  beforeEach(() => {
    client = newClient();
  });
  afterEach(() => client.clear());

  it('cancels queries, clears the cache and removes the persisted blob, in that order', async () => {
    const { persistence, storage } = setup();
    attachPersister(client, persistence.persister);
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });
    expect(storage.map.has(PERSIST_KEY)).toBe(true);

    const cancel = jest.spyOn(client, 'cancelQueries');
    const clear = jest.spyOn(client, 'clear');

    await clearAll(client);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(clear.mock.invocationCallOrder[0]);
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(storage.removeItem.mock.invocationCallOrder[0]);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('stops a query that is still loading', async () => {
    const { persistence } = setup();
    attachPersister(client, persistence.persister);
    let aborted = false;
    void client
      .fetchQuery({
        queryKey: ['feed', 'slow'],
        queryFn: ({ signal }) =>
          new Promise((_, reject) => {
            signal.addEventListener('abort', () => {
              aborted = true;
              reject(new Error('aborted'));
            });
          }),
      })
      .catch(() => {});

    await clearAll(client);

    expect(aborted).toBe(true);
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('takes the persister as an argument for a client that no provider set up', async () => {
    const { persistence, storage } = setup();
    await seed(client, ['feed', 'list'], [1]);
    await persistQueryClientSave({ queryClient: client, ...persistence.persistOptions });

    await clearAll(client, persistence.persister);

    expect(storage.map.has(PERSIST_KEY)).toBe(false);
  });

  it('empties the memory of a client that has no persister', async () => {
    await seed(client, ['feed', 'list'], [1]);
    await expect(clearAll(client)).resolves.toBeUndefined();
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('deletes the default blob in AsyncStorage when the client has no persister at all', async () => {
    await AsyncStorage.setItem(PERSIST_KEY, JSON.stringify({ timestamp: Date.now(), buster: '3.0.0:42' }));
    await seed(client, ['feed', 'list'], [1]);

    await clearAll(client);

    await expect(AsyncStorage.getItem(PERSIST_KEY)).resolves.toBeNull();
  });

  it('drops invalidations that were queued before it ran', async () => {
    jest.useFakeTimers();
    try {
      const { persistence } = setup();
      attachPersister(client, persistence.persister);
      const spy = jest.spyOn(client, 'invalidateQueries');

      void invalidateForNotice(client, [['feed', 'list']]);
      await clearAll(client);
      await jest.advanceTimersByTimeAsync(10);

      expect(spy).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('rejects when the blob cannot be removed, after the memory was cleared', async () => {
    const { persistence, storage } = setup();
    attachPersister(client, persistence.persister);
    await seed(client, ['feed', 'list'], [1]);
    storage.removeItem.mockRejectedValueOnce(new Error('disk full'));

    await expect(clearAll(client)).rejects.toThrow('disk full');
    expect(client.getQueryCache().getAll()).toEqual([]);
  });
});
