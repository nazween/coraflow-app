import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { AppState } from 'react-native';

import {
  createQueryClient,
  GC_TIME_MS,
  MAX_QUERY_RETRIES,
  MAX_QUERY_RETRY_AFTER_SECONDS,
  queryRetryDelay,
  shouldRetryQuery,
  STALE_TIME_MS,
} from '../client';

// A stand-in for the API client's ApiError: the query layer only looks at its shape.
class FakeApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    private readonly retryable: boolean,
    readonly retryAfter: number | null = null,
  ) {
    super(code);
  }

  isRetryable() {
    return this.retryable;
  }
}

describe('createQueryClient defaults', () => {
  it('uses a 30 second stale time and a 24 hour garbage collection time', () => {
    const queries = createQueryClient().getDefaultOptions().queries!;
    expect(STALE_TIME_MS).toBe(30_000);
    expect(GC_TIME_MS).toBe(24 * 60 * 60 * 1000);
    expect(queries.staleTime).toBe(30_000);
    expect(queries.gcTime).toBe(86_400_000);
  });

  it('refetches stale queries when the phone reconnects', () => {
    expect(createQueryClient().getDefaultOptions().queries!.refetchOnReconnect).toBe(true);
  });

  it('never retries writes made through mutations (the outbox owns retries)', () => {
    expect(createQueryClient().getDefaultOptions().mutations!.retry).toBe(false);
  });

  it('returns a separate client every time', () => {
    expect(createQueryClient()).not.toBe(createQueryClient());
  });
});

describe('shouldRetryQuery', () => {
  it('does not retry an ApiError that says it is not retryable', () => {
    expect(shouldRetryQuery(0, new FakeApiError(403, 'forbidden', false))).toBe(false);
    expect(shouldRetryQuery(0, new FakeApiError(404, 'not_found', false))).toBe(false);
    expect(shouldRetryQuery(0, new FakeApiError(422, 'validation_failed', false))).toBe(false);
  });

  it('retries a retryable ApiError the API client does not retry itself, a limited number of times', () => {
    expect(MAX_QUERY_RETRIES).toBeGreaterThanOrEqual(1);
    for (const error of [
      new FakeApiError(0, 'timeout', true),
      new FakeApiError(502, 'bad_gateway', true),
      new FakeApiError(504, 'gateway_timeout', true),
    ]) {
      expect(shouldRetryQuery(0, error)).toBe(true);
      expect(shouldRetryQuery(MAX_QUERY_RETRIES, error)).toBe(false);
    }
  });

  it('does not send again what the API client already retried or refused to wait for', () => {
    expect(shouldRetryQuery(0, new FakeApiError(0, 'network', true))).toBe(false);
    expect(shouldRetryQuery(0, new FakeApiError(429, 'rate_limited', true, 60))).toBe(false);
    expect(shouldRetryQuery(0, new FakeApiError(429, 'rate_limited', true))).toBe(false);
    expect(shouldRetryQuery(0, new FakeApiError(503, 'busy', true, 5))).toBe(false);
  });

  it('does not retry when the server asks for a longer wait than it accepts', () => {
    expect(MAX_QUERY_RETRY_AFTER_SECONDS).toBe(10);
    expect(shouldRetryQuery(0, new FakeApiError(502, 'bad_gateway', true, 11))).toBe(false);
    expect(shouldRetryQuery(0, new FakeApiError(502, 'bad_gateway', true, 10))).toBe(true);
  });

  it('trusts isRetryable() over the status code', () => {
    expect(shouldRetryQuery(0, new FakeApiError(504, 'gateway_timeout', false))).toBe(false);
    expect(shouldRetryQuery(0, new FakeApiError(404, 'not_found', true))).toBe(true);
  });

  it('judges an error-shaped object without isRetryable() by the plan 5.2 table', () => {
    expect(shouldRetryQuery(0, { status: 0, code: 'timeout' })).toBe(true);
    expect(shouldRetryQuery(0, { status: 502, code: 'bad_gateway' })).toBe(true);
    expect(shouldRetryQuery(0, { status: 504, code: 'gateway_timeout' })).toBe(true);
    expect(shouldRetryQuery(0, { status: 503, code: 'busy' })).toBe(false);
    expect(shouldRetryQuery(0, { status: 429, code: 'rate_limited' })).toBe(false);
    expect(shouldRetryQuery(0, { status: 0, code: 'network' })).toBe(false);
    expect(shouldRetryQuery(0, { status: 401, code: 'unauthenticated' })).toBe(false);
    expect(shouldRetryQuery(0, { status: 403, code: 'forbidden' })).toBe(false);
    expect(shouldRetryQuery(0, { status: 500, code: 'server_error' })).toBe(false);
  });

  it('retries any other error a limited number of times', () => {
    expect(shouldRetryQuery(0, new Error('boom'))).toBe(true);
    expect(shouldRetryQuery(MAX_QUERY_RETRIES, new Error('boom'))).toBe(false);
    expect(shouldRetryQuery(0, 'not an error object')).toBe(true);
  });

  it('is what the client applies to a real fetch', async () => {
    jest.useFakeTimers();
    try {
      const client = createQueryClient();

      const refused = jest.fn(async () => {
        throw new FakeApiError(403, 'forbidden', false);
      });
      await expect(client.fetchQuery({ queryKey: ['feed', 'list'], queryFn: refused })).rejects.toThrow('forbidden');
      expect(refused).toHaveBeenCalledTimes(1);

      // A 429 that asks for a minute: the API client threw it at once, so the query fails without a re-send.
      const limited = jest.fn(async () => {
        throw new FakeApiError(429, 'rate_limited', true, 60);
      });
      const limitedRun = client.fetchQuery({ queryKey: ['feed', 'limited'], queryFn: limited }).catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(120_000);
      await expect(limitedRun).resolves.toBeInstanceOf(FakeApiError);
      expect(limited).toHaveBeenCalledTimes(1);

      // A 503 "busy" with Retry-After 5: the API client already made its four requests.
      const busy = jest.fn(async () => {
        throw new FakeApiError(503, 'busy', true, 5);
      });
      const busyRun = client.fetchQuery({ queryKey: ['feed', 'busy'], queryFn: busy }).catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(60_000);
      await expect(busyRun).resolves.toBeInstanceOf(FakeApiError);
      expect(busy).toHaveBeenCalledTimes(1);

      // A 502 with Retry-After 3: one more try, and not before three seconds have passed.
      const restarting = jest.fn(async () => {
        throw new FakeApiError(502, 'bad_gateway', true, 3);
      });
      const restartingRun = client
        .fetchQuery({ queryKey: ['feed', 'restarting'], queryFn: restarting })
        .catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(2_900);
      expect(restarting).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(60_000);
      await expect(restartingRun).resolves.toBeInstanceOf(FakeApiError);
      expect(restarting).toHaveBeenCalledTimes(MAX_QUERY_RETRIES + 1);

      client.clear();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('queryRetryDelay', () => {
  it('waits at least the Retry-After, plus up to half a second of jitter', () => {
    expect(queryRetryDelay(0, new FakeApiError(502, 'bad_gateway', true, 3), () => 0)).toBe(3_000);
    expect(queryRetryDelay(0, new FakeApiError(502, 'bad_gateway', true, 3), () => 1)).toBe(3_500);
  });

  it('uses jittered exponential backoff without a Retry-After', () => {
    expect(queryRetryDelay(0, new Error('boom'), () => 0)).toBe(500);
    expect(queryRetryDelay(0, new Error('boom'), () => 1)).toBe(1_000);
    expect(queryRetryDelay(1, new FakeApiError(0, 'timeout', true), () => 0)).toBe(1_000);
    expect(queryRetryDelay(1, new FakeApiError(0, 'timeout', true), () => 1)).toBe(2_000);
  });

  it('is the delay the client applies', () => {
    expect(createQueryClient().getDefaultOptions().queries!.retryDelay).toEqual(expect.any(Function));
  });
});

describe('createQueryClient wiring', () => {
  const netInfoListen = NetInfo.addEventListener as unknown as jest.Mock;

  afterEach(() => {
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
  });

  it('feeds AppState changes to focusManager', () => {
    const remove = jest.fn();
    // jest.setup.ts already makes this a mock function; the next call returns a subscription we can watch.
    const listen = AppState.addEventListener as unknown as jest.Mock;
    listen.mockReturnValueOnce({ remove });

    createQueryClient();
    expect(listen).toHaveBeenCalledWith('change', expect.any(Function));
    const onChange = listen.mock.calls[listen.mock.calls.length - 1][1] as (state: string) => void;

    onChange('background');
    expect(focusManager.isFocused()).toBe(false);
    onChange('inactive');
    expect(focusManager.isFocused()).toBe(false);
    onChange('active');
    expect(focusManager.isFocused()).toBe(true);

    // Creating another client replaces the listener instead of stacking a second one.
    createQueryClient();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('feeds NetInfo changes to onlineManager', () => {
    createQueryClient();
    expect(netInfoListen).toHaveBeenCalledWith(expect.any(Function));
    const onNet = netInfoListen.mock.calls[netInfoListen.mock.calls.length - 1][0] as (state: object) => void;

    onNet({ isConnected: false, isInternetReachable: false });
    expect(onlineManager.isOnline()).toBe(false);
    onNet({ isConnected: true, isInternetReachable: true });
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('treats an unknown connection state as online and ignores a captive-portal reachability flag', () => {
    createQueryClient();
    const onNet = netInfoListen.mock.calls[netInfoListen.mock.calls.length - 1][0] as (state: object) => void;

    onNet({ isConnected: null, isInternetReachable: null });
    expect(onlineManager.isOnline()).toBe(true);
    onNet({ isConnected: true, isInternetReachable: false });
    expect(onlineManager.isOnline()).toBe(true);
  });
});
