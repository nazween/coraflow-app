import { hashKey, matchQuery, type QueryClient, type QueryKey } from '@tanstack/react-query';

interface Batch {
  keys: Map<string, QueryKey>;
  timer: ReturnType<typeof setTimeout>;
  promise: Promise<void>;
  settle: () => void;
}

// One open batch per client. It lives until the end of the current tick.
const batches = new WeakMap<QueryClient, Batch>();

function openBatch(client: QueryClient): Batch {
  let settle: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const batch: Batch = {
    keys: new Map(),
    promise,
    settle,
    timer: setTimeout(() => {
      batches.delete(client);
      const wanted = Array.from(batch.keys.values());
      // One pass over the cache: a query that several keys match is invalidated and refetched once.
      client
        .invalidateQueries({
          predicate: (query) => wanted.some((queryKey) => matchQuery({ queryKey }, query)),
          // Mounted queries refetch now. The rest are only marked stale and refetch when a screen mounts them,
          // so a notice never makes the phone download data nobody is looking at.
          refetchType: 'active',
        })
        .catch(() => {})
        .then(batch.settle);
    }, 0),
  };
  return batch;
}

/**
 * Invalidates what a change notice touches (plan 7 and 9.4). `keyLists` is the list of query keys the notice
 * maps to, for example what the module registry returns for it.
 *
 * Only mounted ("active") queries are refetched. Calls made in the same tick are merged into one invalidation
 * pass, so the burst of notices after one server change, or a pulse that reports several modules, refetches
 * each mounted query once.
 *
 * Returns a promise that settles after the batch has run and its refetches have finished. It never rejects.
 */
export function invalidateForNotice(client: QueryClient, keyLists: readonly QueryKey[]): Promise<void> {
  // An empty key matches every query: a notice must never be able to ask for that by accident.
  const usable = keyLists.filter((key) => Array.isArray(key) && key.length > 0);
  if (usable.length === 0) return Promise.resolve();

  let batch = batches.get(client);
  if (!batch) {
    batch = openBatch(client);
    batches.set(client, batch);
  }
  for (const key of usable) batch.keys.set(hashKey(key), key);
  return batch.promise;
}

/** Forgets the invalidations that have not run yet. Sign-out does this together with clearing the cache. */
export function dropPendingInvalidations(client: QueryClient): void {
  const batch = batches.get(client);
  if (!batch) return;
  clearTimeout(batch.timer);
  batches.delete(client);
  batch.settle();
}
