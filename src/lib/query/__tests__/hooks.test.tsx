import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { nextCursorOf, useApiInfiniteQuery, useApiQuery, type CursorPageMeta } from '../hooks';
import { keys } from '../keys';

const feedKeys = keys('feed');

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('nextCursorOf', () => {
  it('returns the cursor of the next page', () => {
    expect(nextCursorOf({ next_cursor: 'abc', has_more: true })).toBe('abc');
    expect(nextCursorOf({ next_cursor: 'abc' })).toBe('abc');
    expect(nextCursorOf({ next_cursor: 25 })).toBe('25');
  });

  it('ends the paging on a null or empty cursor, or when has_more is false', () => {
    expect(nextCursorOf({ next_cursor: null, has_more: false })).toBeUndefined();
    expect(nextCursorOf({ next_cursor: null })).toBeUndefined();
    expect(nextCursorOf({ next_cursor: '' })).toBeUndefined();
    expect(nextCursorOf({ next_cursor: 'abc', has_more: false })).toBeUndefined();
    expect(nextCursorOf({})).toBeUndefined();
    expect(nextCursorOf(undefined)).toBeUndefined();
    expect(nextCursorOf(null)).toBeUndefined();
  });
});

describe('useApiQuery', () => {
  it('stores the envelope under the module key and hands the fetcher an abort signal', async () => {
    const { client, wrapper } = setup();
    const fetcher = jest.fn(async () => ({ data: { id: 3, title: 'Hello' }, meta: { etag: 'v1' } }));

    const { result } = await renderHook(() => useApiQuery(feedKeys.detail(3), fetcher), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual({ data: { id: 3, title: 'Hello' }, meta: { etag: 'v1' } });
    expect(client.getQueryData(['feed', 'detail', 3])).toEqual(result.current.data);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [context] = fetcher.mock.calls[0] as unknown as [{ signal: AbortSignal }];
    expect(context.signal).toBeDefined();
    expect(typeof context.signal.aborted).toBe('boolean');
    client.clear();
  });

  it('stores an empty meta when the fetcher returns none', async () => {
    const { client, wrapper } = setup();
    const { result } = await renderHook(() => useApiQuery(feedKeys.list(), async () => ({ data: [1, 2] })), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual({ data: [1, 2], meta: {} });
    client.clear();
  });

  it('passes select, enabled and other TanStack options on', async () => {
    const { client, wrapper } = setup();
    const fetcher = jest.fn(async () => ({ data: ['a', 'b'], meta: {} }));

    const off = await renderHook(() => useApiQuery(feedKeys.list(), fetcher, { enabled: false }), { wrapper });
    expect(off.result.current.fetchStatus).toBe('idle');
    expect(fetcher).not.toHaveBeenCalled();

    const picked = await renderHook(
      () => useApiQuery(feedKeys.custom('names'), fetcher, { select: (page) => page.data.length }),
      { wrapper },
    );
    await waitFor(() => expect(picked.result.current.data).toBe(2));
    client.clear();
  });

  it('surfaces the error of a failed fetch', async () => {
    const { client, wrapper } = setup();
    const { result } = await renderHook(
      () =>
        useApiQuery(feedKeys.list(), async () => {
          throw new Error('Not allowed');
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Not allowed');
    client.clear();
  });

  it('sets meta.persist to false only when persist: false is passed, and keeps the caller meta', async () => {
    const { client, wrapper } = setup();
    const fetcher = async () => ({ data: 1 });

    const hidden = await renderHook(
      () => useApiQuery(feedKeys.custom('hidden'), fetcher, { persist: false, meta: { label: 'x' } }),
      { wrapper },
    );
    const plain = await renderHook(() => useApiQuery(feedKeys.custom('plain'), fetcher), { wrapper });
    const explicit = await renderHook(() => useApiQuery(feedKeys.custom('explicit'), fetcher, { persist: true }), {
      wrapper,
    });
    await waitFor(() => expect(hidden.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(plain.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(explicit.result.current.isSuccess).toBe(true));

    expect(client.getQueryCache().find({ queryKey: ['feed', 'hidden'] })?.meta).toEqual({ label: 'x', persist: false });
    expect(client.getQueryCache().find({ queryKey: ['feed', 'plain'] })?.meta).toBeUndefined();
    expect(client.getQueryCache().find({ queryKey: ['feed', 'explicit'] })?.meta?.persist).not.toBe(false);
    client.clear();
  });
});

describe('useApiInfiniteQuery', () => {
  interface Post {
    id: number;
  }

  /** A fake server with 5 posts and a page size of 2. */
  function pager() {
    const all: Post[] = [1, 2, 3, 4, 5].map((id) => ({ id }));
    return jest.fn(async ({ cursor }: { cursor: string | undefined; signal: AbortSignal }) => {
      const start = cursor === undefined ? 0 : Number(cursor);
      const end = start + 2;
      const more = end < all.length;
      const meta: CursorPageMeta = { next_cursor: more ? String(end) : null, has_more: more };
      return { data: all.slice(start, end), meta };
    });
  }

  it('loads the first page without a cursor, then follows meta.next_cursor', async () => {
    const { client, wrapper } = setup();
    const fetcher = pager();

    const { result } = await renderHook(() => useApiInfiniteQuery<Post>(feedKeys.list({ kind: 'all' }), fetcher), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(fetcher.mock.calls[0]?.[0].cursor).toBeUndefined();
    expect(result.current.data?.items).toEqual([{ id: 1 }, { id: 2 }]);
    expect(result.current.hasNextPage).toBe(true);

    // TanStack tells React about a change one tick after it happened, so wait for the render.
    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() => expect(result.current.data?.items.map((post) => post.id)).toEqual([1, 2, 3, 4]));
    expect(fetcher.mock.calls[1]?.[0].cursor).toBe('2');
    expect(result.current.hasNextPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() => expect(result.current.data?.items.map((post) => post.id)).toEqual([1, 2, 3, 4, 5]));
    expect(fetcher.mock.calls[2]?.[0].cursor).toBe('4');
    expect(result.current.hasNextPage).toBe(false);
    expect(result.current.data?.pages).toHaveLength(3);
    client.clear();
  });

  it('stores the pages under the module key, so a notice for the module reaches them', async () => {
    const { client, wrapper } = setup();
    const { result } = await renderHook(() => useApiInfiniteQuery<Post>(feedKeys.list(), pager()), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(client.getQueryCache().find({ queryKey: ['feed', 'list'] })).toBeDefined();
    expect(client.getQueryCache().findAll({ queryKey: feedKeys.all() })).toHaveLength(1);
    client.clear();
  });

  it('stops after a last page that has no cursor', async () => {
    const { client, wrapper } = setup();
    const fetcher = jest.fn(async () => ({ data: [{ id: 1 }], meta: { next_cursor: null, has_more: false } }));

    const { result } = await renderHook(() => useApiInfiniteQuery<Post>(feedKeys.list(), fetcher), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.hasNextPage).toBe(false);
    expect(result.current.data?.items).toEqual([{ id: 1 }]);
    client.clear();
  });

  it('copes with a fetcher that returns no meta and with a page whose data is not a list', async () => {
    const { client, wrapper } = setup();
    const { result } = await renderHook(
      () => useApiInfiniteQuery<Post>(feedKeys.list(), async () => ({ data: null as unknown as Post[] })),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.items).toEqual([]);
    expect(result.current.data?.pages[0]?.meta).toEqual({});
    expect(result.current.hasNextPage).toBe(false);
    client.clear();
  });

  it('keeps the same items array while nothing was fetched', async () => {
    const { client, wrapper } = setup();
    const { result, rerender } = await renderHook(() => useApiInfiniteQuery<Post>(feedKeys.list(), pager()), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const first = result.current.data?.items;

    await rerender({});
    expect(result.current.data?.items).toBe(first);
    client.clear();
  });

  it('sets meta.persist to false when persist: false is passed', async () => {
    const { client, wrapper } = setup();
    const { result } = await renderHook(
      () => useApiInfiniteQuery<Post>(feedKeys.custom('private'), pager(), { persist: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(client.getQueryCache().find({ queryKey: ['feed', 'private'] })?.meta).toEqual({ persist: false });
    client.clear();
  });
});
