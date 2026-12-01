import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query';

import { dropPendingInvalidations, invalidateForNotice } from '../invalidate';

const flush = () => jest.advanceTimersByTimeAsync(0);

describe('invalidateForNotice', () => {
  let client: QueryClient;

  beforeEach(() => {
    jest.useFakeTimers();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  });

  afterEach(() => {
    client.clear();
    jest.useRealTimers();
  });

  /** A mounted query: it has an observer, so TanStack calls it "active". */
  async function mount(queryKey: QueryKey) {
    const queryFn = jest.fn(async () => ({ data: 'x' }));
    const observer = new QueryObserver(client, { queryKey, queryFn });
    const unsubscribe = observer.subscribe(() => {});
    await flush();
    queryFn.mockClear();
    return { queryFn, unsubscribe };
  }

  /** A query that is cached but not mounted. */
  async function cacheOnly(queryKey: QueryKey) {
    const queryFn = jest.fn(async () => ({ data: 'x' }));
    await client.fetchQuery({ queryKey, queryFn });
    queryFn.mockClear();
    return { queryFn };
  }

  it('refetches the mounted queries that match, once, and only after the tick ends', async () => {
    const list = await mount(['feed', 'list']);
    const other = await mount(['wifi', 'list']);

    void invalidateForNotice(client, [['feed', 'list']]);
    expect(list.queryFn).not.toHaveBeenCalled();

    await flush();
    expect(list.queryFn).toHaveBeenCalledTimes(1);
    expect(other.queryFn).not.toHaveBeenCalled();
  });

  it('invalidates unmounted queries without refetching them (refetchType "active" only)', async () => {
    const idle = await cacheOnly(['feed', 'detail', 5]);

    void invalidateForNotice(client, [['feed', 'detail', 5]]);
    await flush();

    expect(idle.queryFn).not.toHaveBeenCalled();
    expect(client.getQueryState(['feed', 'detail', 5])?.isInvalidated).toBe(true);
  });

  it('calls invalidateQueries once per batch with refetchType "active"', async () => {
    const spy = jest.spyOn(client, 'invalidateQueries');

    void invalidateForNotice(client, [['feed', 'list']]);
    void invalidateForNotice(client, [['feed', 'counts'], ['wifi', 'list']]);
    void invalidateForNotice(client, [['feed', 'list']]);
    expect(spy).not.toHaveBeenCalled();

    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ refetchType: 'active' }));
  });

  it('merges calls made in the same tick: each active query refetches once, not once per call', async () => {
    const list = await mount(['feed', 'list']);
    const counts = await mount(['feed', 'counts']);
    const detail = await mount(['feed', 'detail', 9]);

    void invalidateForNotice(client, [['feed', 'list'], ['feed', 'detail', 9]]);
    void invalidateForNotice(client, [['feed', 'list'], ['feed', 'counts']]);
    void invalidateForNotice(client, [['feed']]);
    await flush();

    expect(list.queryFn).toHaveBeenCalledTimes(1);
    expect(counts.queryFn).toHaveBeenCalledTimes(1);
    expect(detail.queryFn).toHaveBeenCalledTimes(1);
  });

  it('matches by key prefix, so [module, "list"] covers every filtered list but not a detail', async () => {
    const filtered = await mount(['exit_pass', 'list', { status: 'pending' }]);
    const detail = await mount(['exit_pass', 'detail', 1]);

    void invalidateForNotice(client, [['exit_pass', 'list']]);
    await flush();

    expect(filtered.queryFn).toHaveBeenCalledTimes(1);
    expect(detail.queryFn).not.toHaveBeenCalled();
  });

  it('starts a new batch for calls made in a later tick', async () => {
    const spy = jest.spyOn(client, 'invalidateQueries');

    void invalidateForNotice(client, [['feed', 'list']]);
    await flush();
    void invalidateForNotice(client, [['feed', 'list']]);
    await flush();

    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('gives every caller of a batch the same promise, settled once the batch ran', async () => {
    const first = invalidateForNotice(client, [['feed', 'list']]);
    const second = invalidateForNotice(client, [['wifi', 'list']]);
    expect(second).toBe(first);

    let settled = false;
    void first.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    await flush();
    await expect(first).resolves.toBeUndefined();
    expect(settled).toBe(true);
  });

  it('keeps one batch per client', async () => {
    const otherClient = new QueryClient();
    const spyA = jest.spyOn(client, 'invalidateQueries');
    const spyB = jest.spyOn(otherClient, 'invalidateQueries');

    void invalidateForNotice(client, [['feed', 'list']]);
    void invalidateForNotice(otherClient, [['feed', 'list']]);
    await flush();

    expect(spyA).toHaveBeenCalledTimes(1);
    expect(spyB).toHaveBeenCalledTimes(1);
    otherClient.clear();
  });

  it('does nothing, and schedules nothing, for an empty list', async () => {
    const spy = jest.spyOn(client, 'invalidateQueries');

    await expect(invalidateForNotice(client, [])).resolves.toBeUndefined();
    expect(jest.getTimerCount()).toBe(0);
    await flush();
    expect(spy).not.toHaveBeenCalled();
  });

  it('ignores an empty key, which would otherwise match every query', async () => {
    const list = await mount(['feed', 'list']);

    void invalidateForNotice(client, [[]]);
    await flush();
    expect(list.queryFn).not.toHaveBeenCalled();

    void invalidateForNotice(client, [[], ['feed', 'list']]);
    await flush();
    expect(list.queryFn).toHaveBeenCalledTimes(1);
  });

  it('treats object keys with the same content as the same key', async () => {
    const list = await mount(['feed', 'list', { a: 1, b: 2 }]);

    void invalidateForNotice(client, [['feed', 'list', { a: 1, b: 2 }]]);
    void invalidateForNotice(client, [['feed', 'list', { b: 2, a: 1 }]]);
    await flush();

    expect(list.queryFn).toHaveBeenCalledTimes(1);
  });

  it('can drop a pending batch (sign-out)', async () => {
    const spy = jest.spyOn(client, 'invalidateQueries');

    const pending = invalidateForNotice(client, [['feed', 'list']]);
    dropPendingInvalidations(client);
    await flush();

    expect(spy).not.toHaveBeenCalled();
    await expect(pending).resolves.toBeUndefined();
    // A later call starts a fresh batch.
    void invalidateForNotice(client, [['feed', 'list']]);
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not reject when a refetch fails', async () => {
    const queryFn = jest.fn().mockResolvedValueOnce('ok').mockRejectedValue(new Error('busy'));
    new QueryObserver(client, { queryKey: ['feed', 'list'], queryFn }).subscribe(() => {});
    await flush();

    const done = invalidateForNotice(client, [['feed', 'list']]);
    await flush();
    await expect(done).resolves.toBeUndefined();
  });
});
