import type { PersistedClient } from '@tanstack/react-query-persist-client';

import { createPersister, discardPendingQueryPersists } from '../persist';

// R-FIX-01: the test-boundary guard of the query-cache writes.
describe('a save queued before a test boundary', () => {
  const THROTTLE_MS = 20;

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

  const persisterOn = (storage: ReturnType<typeof memoryStorage>, key: string) =>
    createPersister({
      getUserId: () => 42,
      isSharedDevice: () => false,
      noPersistModules: [],
      appVersion: '3.0.0',
      storage,
      key,
      throttleTime: THROTTLE_MS,
    }).persister;

  const blob = (): PersistedClient => ({
    timestamp: Date.now(),
    buster: '',
    clientState: { mutations: [], queries: [] },
  });

  const afterThrottle = () => new Promise((resolve) => setTimeout(resolve, THROTTLE_MS * 5));

  it('is dropped when its turn comes after the boundary', async () => {
    const storage = memoryStorage();
    void persisterOn(storage, 'cache.a').persistClient(blob());
    discardPendingQueryPersists();
    await afterThrottle();
    expect(storage.map.has('cache.a')).toBe(false);
  });

  it('is still dropped when another persister queues a save after the boundary', async () => {
    const storage = memoryStorage();
    void persisterOn(storage, 'cache.a').persistClient(blob());
    discardPendingQueryPersists();
    void persisterOn(storage, 'cache.b').persistClient(blob());
    await afterThrottle();
    expect(storage.map.has('cache.a')).toBe(false);
    expect(storage.map.has('cache.b')).toBe(true);
  });

  it('a save queued and written within one test still lands', async () => {
    const storage = memoryStorage();
    void persisterOn(storage, 'cache.a').persistClient(blob());
    await afterThrottle();
    expect(storage.map.has('cache.a')).toBe(true);
  });
});
