import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useIsRestoring, useQueryClient, type QueryClient, type UseInfiniteQueryResult } from '@tanstack/react-query';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import { STALE_TIME_MS, useApiInfiniteQuery, useApiQuery, type ApiInfiniteData, type CursorPageMeta } from '@/lib/query';

import { getFeed, getInstagram, getPost } from '../api';
import { uniqueByKey } from '../items';
import { feedInstagramKey, feedListKey, feedPostKey } from '../keys';
import type { FeedItem, FeedPageMeta, InstagramTile } from '../types';

import { useAppActive } from './useReactionSync';

/** The Instagram strip changes a few times a day, so a read is reused for five minutes. */
const INSTAGRAM_STALE_MS = 5 * 60_000;

type RawList = { pages: unknown[]; pageParams: unknown[] };

/**
 * Drops every page after the first from the cached list, keeping its age. Answers whether anything was dropped.
 *
 * The server builds the whole feed for every page it is asked for, and a read of the list asks for every loaded page again (one
 * merge each). So every read of the list that this module starts by itself, and pull to refresh, start from the first page.
 */
function trimToFirstPage(client: QueryClient): boolean {
  const data = client.getQueryData<RawList>(feedListKey());
  if (!data || !Array.isArray(data.pages) || data.pages.length <= 1) return false;
  client.setQueryData(
    feedListKey(),
    { ...data, pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
    { updatedAt: client.getQueryState(feedListKey())?.dataUpdatedAt },
  );
  return true;
}

/** Whether the cached list should be read again: nothing cached, marked stale by a notice, or older than 30 s. */
function isListStale(client: QueryClient): boolean {
  const state = client.getQueryState(feedListKey());
  if (!state || state.data === undefined) return true;
  return state.isInvalidated || Date.now() - state.dataUpdatedAt >= STALE_TIME_MS;
}

export interface UseFeed {
  /** The infinite query itself: `isError`, `error`, `fetchStatus` ('paused' while offline), `hasNextPage`, `fetchNextPage`. */
  query: UseInfiniteQueryResult<ApiInfiniteData<FeedItem, FeedPageMeta>, Error>;
  /** Every loaded entry in order, each key once. Undefined while there is no answer (loading, or failed with nothing cached). */
  items: FeedItem[] | undefined;
  /** Pull to refresh: the first page again (the pages after it are dropped, as each page costs the server a whole merge). Never rejects. */
  refresh: () => Promise<void>;
}

export interface UseFeedOptions {
  /** Called when a read this hook starts by itself dropped the pages after the first (the screen goes back to the top then). */
  onTrimmed?: () => void;
}

/**
 * The unified feed, ten entries a page, paged by cursor. Every loaded page is persisted with the rest of the module's cache.
 *
 * When the list is read again:
 *  - the Feed tab gaining focus (a tab stays mounted once opened, so TanStack never sees it "mount" again), the first mount
 *    after a restore, and the app returning to the foreground while the tab is focused: only when the list is stale (30 s, or
 *    marked stale by a notice), and then from the first page alone (`trimToFirstPage`);
 *  - a notice while the tab is focused: TanStack refetches the pages on screen, so the person keeps their place;
 *  - a notice while the tab is not focused only marks the list stale: the query is not subscribed then, so it is not "active",
 *    and the next focus reads one page;
 *  - pull to refresh: the first page.
 * TanStack's own refetch on mount and on window focus are off, because they would read every loaded page.
 */
export function useFeed(options: UseFeedOptions = {}): UseFeed {
  const client = useQueryClient();
  const focused = useScreenFocus();
  const active = useAppActive();
  const restoring = useIsRestoring();
  const query = useApiInfiniteQuery<FeedItem, FeedPageMeta>(feedListKey(), ({ cursor, signal }) => getFeed(cursor, signal), {
    subscribed: focused,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  const rows = query.data?.items;
  const items = useMemo(() => (rows ? uniqueByKey(rows) : undefined), [rows]);

  // The latest callback, kept outside render so the read below does not start again when the screen passes a new one.
  const onTrimmed = useRef(options.onTrimmed);
  useEffect(() => {
    onTrimmed.current = options.onTrimmed;
  }, [options.onTrimmed]);

  const { refetch } = query;

  // The automatic read: on focus, on the first mount, and when the app comes back to the foreground.
  useEffect(() => {
    if (!focused || !active || restoring) return;
    // A read that is on its way (or waiting for the connection) is left alone; it brings the list up to date itself.
    if (client.getQueryState(feedListKey())?.fetchStatus !== 'idle') return;
    if (!isListStale(client)) return;
    if (trimToFirstPage(client)) onTrimmed.current?.();
    void refetch({ cancelRefetch: false }).catch(() => undefined);
  }, [client, focused, active, restoring, refetch]);

  const refresh = useCallback(async () => {
    // The person is at the top when they pull, so dropping the later pages loses nothing they see.
    trimToFirstPage(client);
    try {
      await refetch();
    } catch {
      // The screen shows the error state itself.
    }
  }, [client, refetch]);

  return { query, items, refresh };
}

/** The Instagram strip. Failing is quiet: the strip is a nicety, so an error shows nothing. */
export function useInstagram() {
  return useApiQuery<InstagramTile[], CursorPageMeta, InstagramTile[]>(
    feedInstagramKey(),
    async ({ signal }) => ({ data: await getInstagram(signal) }),
    { staleTime: INSTAGRAM_STALE_MS, select: (page) => page.data },
  );
}

/** One staff post, for the push deep link. `id` is the route's digits. */
export function usePost(id: string, enabled = true) {
  return useApiQuery<FeedItem, CursorPageMeta, FeedItem>(
    feedPostKey(id),
    async ({ signal }) => ({ data: await getPost(id, signal) }),
    { enabled, staleTime: STALE_TIME_MS, select: (page) => page.data },
  );
}
