import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryFunctionContext,
  type UseInfiniteQueryOptions,
  type UseInfiniteQueryResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';

import type { ModuleQueryKey } from './keys';

/**
 * The paging keys of a cursor-paged answer (plan 5.4). Any other key of `meta` is allowed and kept. These types
 * match what the API client returns, but this file does not import src/lib/api: a fetcher is just a function.
 */
export interface CursorPageMeta {
  next_cursor?: string | number | null;
  has_more?: boolean;
  [key: string]: unknown;
}

/** What a read returns and what the cache holds: the payload and the `meta` of the envelope (plan 5.1). */
export interface ApiPage<T, M extends object = CursorPageMeta> {
  data: T;
  meta: M;
}

/** What a fetcher may return. A missing `meta` is stored as `{}`, so screens can always read `page.meta`. */
export interface ApiFetched<T, M extends object = CursorPageMeta> {
  data: T;
  meta?: M | undefined;
}

/** What every fetcher receives: pass `signal` on to the API client so a query that leaves the screen is cancelled. */
export interface QueryFetchContext {
  signal: AbortSignal;
}

/** What the fetcher of an infinite query receives. `cursor` is `undefined` for the first page. */
export interface PageFetchContext extends QueryFetchContext {
  cursor: string | undefined;
}

export type ApiFetcher<T, M extends object = CursorPageMeta> = (context: QueryFetchContext) => Promise<ApiFetched<T, M>>;
export type ApiPageFetcher<T, M extends object = CursorPageMeta> = (
  context: PageFetchContext,
) => Promise<ApiFetched<T[], M>>;

interface PersistOption {
  /**
   * `false` keeps this query's result off the disk (it sets `meta.persist: false`, which the persister checks).
   * Use it for data that must not outlive the screen. Omit it otherwise: whether a module is persisted at all is
   * decided by the module's `persist` flag, not here.
   */
  persist?: boolean;
}

/** The options of `useApiQuery`: all of TanStack's except the ones the hook sets itself. */
export type ApiQueryOptions<T, M extends object, TData, TError> = Omit<
  UseQueryOptions<ApiPage<T, M>, TError, TData, ModuleQueryKey>,
  'queryKey' | 'queryFn'
> &
  PersistOption;

/** The `data` of an infinite query: TanStack's `pages` and `pageParams`, plus every page's rows in one list. */
export interface ApiInfiniteData<T, M extends object = CursorPageMeta>
  extends InfiniteData<ApiPage<T[], M>, string | undefined> {
  /** The rows of all pages loaded so far, in order. The same array while nothing was fetched. */
  items: T[];
}

/** The options of `useApiInfiniteQuery`: all of TanStack's except the ones the hook sets itself. */
export type ApiInfiniteQueryOptions<T, M extends object, TError> = Omit<
  UseInfiniteQueryOptions<
    ApiPage<T[], M>,
    TError,
    ApiInfiniteData<T, M>,
    ModuleQueryKey,
    string | undefined
  >,
  'queryKey' | 'queryFn' | 'initialPageParam' | 'getNextPageParam' | 'getPreviousPageParam' | 'select'
> &
  PersistOption;

function metaFor(meta: UseQueryOptions['meta'], persist: boolean | undefined): UseQueryOptions['meta'] {
  return persist === false ? { ...meta, persist: false } : meta;
}

function pageOf<T, M extends object>(fetched: ApiFetched<T, M>): ApiPage<T, M> {
  return { data: fetched.data, meta: fetched.meta ?? ({} as M) };
}

/**
 * The cursor of the page after this one, or `undefined` when this is the last. The server sets `next_cursor` to
 * null and `has_more` to false on the last page (plan 5.4); either one ends the paging.
 */
export function nextCursorOf(meta: CursorPageMeta | null | undefined): string | undefined {
  if (!meta || meta.has_more === false) return undefined;
  const cursor = meta.next_cursor;
  if (typeof cursor === 'string') return cursor === '' ? undefined : cursor;
  return typeof cursor === 'number' ? String(cursor) : undefined;
}

/**
 * Adds `items` to the pages. It is one function for every query, so TanStack keeps the result of the last run and
 * `items` is the same array until a page is fetched: a list that gets it as a prop does not re-render for nothing.
 */
function withItems<T, M extends object>(data: InfiniteData<ApiPage<T[], M>, string | undefined>): ApiInfiniteData<T, M> {
  const items = data.pages.flatMap((page) => (Array.isArray(page.data) ? page.data : []));
  return { ...data, items };
}

/**
 * A query for one read (plan 9.4).
 *
 *     useApiQuery(exitPassKeys.detail(id), ({ signal }) => api.get<ExitPass>(`/exit-passes/${id}`, { signal }))
 *
 * `key` is a module key (see `keys()`), so it starts with the module id. `fetcher` returns the envelope
 * `{data, meta}`; that envelope is what the cache holds and what `query.data` is: read `query.data?.data` and
 * `query.data?.meta`. Pass `select` to get something else, for example `select: (page) => page.data`.
 *
 * The defaults (30 seconds stale, retry rule, refetch on reconnect) come from `createQueryClient()`. Every other
 * option of TanStack's `useQuery` can be passed.
 */
export function useApiQuery<T, M extends object = CursorPageMeta, TData = ApiPage<T, M>, TError = Error>(
  key: ModuleQueryKey,
  fetcher: ApiFetcher<T, M>,
  options: ApiQueryOptions<T, M, TData, TError> = {},
): UseQueryResult<TData, TError> {
  const { persist, meta, ...rest } = options;
  return useQuery<ApiPage<T, M>, TError, TData, ModuleQueryKey>({
    ...rest,
    queryKey: key,
    queryFn: async ({ signal }: QueryFunctionContext<ModuleQueryKey>) => pageOf(await fetcher({ signal })),
    meta: metaFor(meta, persist),
  });
}

/**
 * A cursor-paged list (plan 5.4 and 9.4), for `CursorList`.
 *
 *     const list = useApiInfiniteQuery(feedKeys.list({ kind }), ({ cursor, signal }) =>
 *       api.get<Post[], CursorMeta>('/feed', { query: { cursor, limit: 20, kind }, signal }))
 *
 * The next page is whatever `meta.next_cursor` of the last page says; the paging ends when it is null or empty, or
 * when `meta.has_more` is false. Call `fetchNextPage()` when the list reaches its end; `hasNextPage` and
 * `isFetchingNextPage` work as in TanStack. `list.data.items` holds the rows of all loaded pages, `list.data.pages`
 * the envelopes.
 *
 * Do not give an infinite query and a plain query the same key: they store different shapes.
 */
export function useApiInfiniteQuery<T, M extends object = CursorPageMeta, TError = Error>(
  key: ModuleQueryKey,
  fetcher: ApiPageFetcher<T, M>,
  options: ApiInfiniteQueryOptions<T, M, TError> = {},
): UseInfiniteQueryResult<ApiInfiniteData<T, M>, TError> {
  const { persist, meta, ...rest } = options;
  return useInfiniteQuery<
    ApiPage<T[], M>,
    TError,
    ApiInfiniteData<T, M>,
    ModuleQueryKey,
    string | undefined
  >({
    ...rest,
    queryKey: key,
    queryFn: async ({ signal, pageParam }) =>
      pageOf(await fetcher({ signal, cursor: typeof pageParam === 'string' ? pageParam : undefined })),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => nextCursorOf(lastPage.meta as CursorPageMeta | undefined),
    select: withItems,
    meta: metaFor(meta, persist),
  });
}
