/**
 * The query layer of CoraFlow (plan section 9.4). It does not import src/lib/api or src/lib/auth: whatever it needs
 * from them (the signed-in user, shared-device mode, the list of modules that must not be persisted) is passed in.
 *
 *   createQueryClient()                    the one QueryClient: 30 s stale, 24 h gc, retry rule, focus and online managers
 *   createPersister({...})                 what may go to disk: the persister, the dehydrate filter, the buster, the max age
 *   <QueryProvider client persistence>     restores the saved cache, saves changes, follows the signed-in user
 *   keys('exit_pass')                      list(filters?), detail(id), counts(), custom(...), all(): every key starts with the module id
 *   invalidateForNotice(client, keyLists)  refetch the mounted queries a change notice touches, once per tick
 *   clearAll(client)                       sign-out and "End shift": cancel, clear memory, delete the blob
 *   useApiQuery / useApiInfiniteQuery      thin hooks over a fetcher that returns {data, meta}; cursor paging
 */
export {
  createQueryClient,
  GC_TIME_MS,
  MAX_QUERY_RETRIES,
  MAX_QUERY_RETRY_AFTER_SECONDS,
  queryRetryDelay,
  shouldRetryQuery,
  STALE_TIME_MS,
  wireQueryManagers,
} from './client';
export { dropPendingInvalidations, invalidateForNotice } from './invalidate';
export { canonicalId, keys } from './keys';
export type { DetailId, ListFilters, ModuleKeys, ModuleQueryKey } from './keys';
export {
  ALWAYS_NO_PERSIST,
  attachPersister,
  clearAll,
  createPersister,
  MAX_PERSISTED_CHARS,
  PERSIST_KEY,
  PERSIST_MAX_AGE_MS,
  PERSIST_THROTTLE_MS,
} from './persist';
export type { CreatePersisterOptions, QueryPersistence, QueryPersistOptions } from './persist';
export { QueryProvider } from './QueryProvider';
export type { QueryProviderProps } from './QueryProvider';
export { nextCursorOf, useApiInfiniteQuery, useApiQuery } from './hooks';
export type {
  ApiFetched,
  ApiFetcher,
  ApiInfiniteData,
  ApiInfiniteQueryOptions,
  ApiPage,
  ApiPageFetcher,
  ApiQueryOptions,
  CursorPageMeta,
  PageFetchContext,
  QueryFetchContext,
} from './hooks';
