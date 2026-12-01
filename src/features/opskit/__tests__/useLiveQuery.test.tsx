import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClientProvider, focusManager, type QueryClient } from '@tanstack/react-query';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

import { createQueryClient, keys } from '@/lib/query';

import { useLiveQuery, type LiveQueryOptions } from '../useLiveQuery';

const hk = keys('hk');

/** A navigation object that can be focused and blurred, as a screen of a navigator is. */
function fakeNavigation(initiallyFocused = true) {
  const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
  let focused = initiallyFocused;
  const navigation = {
    isFocused: () => focused,
    addListener: (type: string, listener: () => void) => {
      listeners[type].add(listener);
      return () => listeners[type].delete(listener);
    },
  };
  const set = (value: boolean) =>
    act(async () => {
      focused = value;
      for (const listener of listeners[value ? 'focus' : 'blur']) listener();
    });
  return { navigation, set };
}

interface Rig {
  client: QueryClient;
  fetcher: jest.Mock;
  nav: ReturnType<typeof fakeNavigation>;
  hook: Awaited<ReturnType<typeof renderHook<ReturnType<typeof useLiveQuery>, { options?: LiveQueryOptions<unknown, object, unknown, Error> }>>>;
}

async function setup(options?: LiveQueryOptions<unknown, object, unknown, Error>, focused = true): Promise<Rig> {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const nav = fakeNavigation(focused);
  const fetcher = jest.fn(async () => ({ data: { rooms: 3 }, meta: { served: 1 } }));
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <NavigationContext.Provider value={nav.navigation as never}>{children}</NavigationContext.Provider>
    </QueryClientProvider>
  );
  const hook = await renderHook(
    ({ options: opts }: { options?: LiveQueryOptions<unknown, object, unknown, Error> }) =>
      useLiveQuery(hk.custom('rooms', 'all'), fetcher, opts),
    { wrapper, initialProps: { options } },
  );
  return { client, fetcher, nav, hook };
}

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

// Promises keep running on their own: only the timers are faked, so a read finishes while the clock is held.
beforeEach(() => jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] }));
afterEach(() => {
  focusManager.setFocused(undefined);
  jest.useRealTimers();
});

describe('useLiveQuery', () => {
  it('reads once when the screen opens and gives the {data, meta} envelope', async () => {
    const { fetcher, hook, client } = await setup();
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    // The answer is in the cache once the read has finished; render again to see what the screen would show.
    await advance(100);
    await hook.rerender({ options: undefined });
    expect(client.getQueryData(hk.custom('rooms', 'all'))).toEqual({ data: { rooms: 3 }, meta: { served: 1 } });
    expect(hook.result.current.data).toEqual({ data: { rooms: 3 }, meta: { served: 1 } });
  });

  it('never polls by itself', async () => {
    const { fetcher } = await setup();
    await advance(0);
    await advance(10 * 60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reads again each time the screen comes back into focus, and not when it leaves', async () => {
    const { fetcher, nav } = await setup();
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await nav.set(false);
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await nav.set(true);
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(2);

    await nav.set(false);
    await nav.set(true);
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('does not start a second read while one is still running', async () => {
    const { fetcher, nav } = await setup();
    await advance(0);
    let release: (value: { data: object; meta: object }) => void = () => {};
    fetcher.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await nav.set(false);
    await nav.set(true);
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(2);

    await nav.set(false);
    await nav.set(true);
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => release({ data: { rooms: 4 }, meta: {} }));
  });

  it('does not read when focus returns and the query is switched off', async () => {
    const { fetcher, nav } = await setup({ enabled: false });
    await nav.set(false);
    await nav.set(true);
    await advance(5000);
    expect(fetcher).not.toHaveBeenCalled();
  });

  describe('with a feed interval', () => {
    it('reads on the timer while the screen is in focus', async () => {
      const { fetcher } = await setup({ feedInterval: 60_000 });
      await advance(0);
      expect(fetcher).toHaveBeenCalledTimes(1);

      await advance(59_999);
      expect(fetcher).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(fetcher).toHaveBeenCalledTimes(2);
      await advance(60_000);
      expect(fetcher).toHaveBeenCalledTimes(3);
    });

    it('stops the timer when the screen loses focus and starts it again, with one read at once, when it returns', async () => {
      const { fetcher, nav } = await setup({ feedInterval: 60_000 });
      await advance(0);
      await nav.set(false);
      await advance(5 * 60_000);
      expect(fetcher).toHaveBeenCalledTimes(1);

      await nav.set(true);
      await advance(0);
      expect(fetcher).toHaveBeenCalledTimes(2);
      await advance(60_000);
      expect(fetcher).toHaveBeenCalledTimes(3);
    });

    it('runs no timer on a screen that was never focused', async () => {
      const { fetcher } = await setup({ feedInterval: 1000 }, false);
      await advance(10_000);
      // Opening reads once; the timer does not.
      expect(fetcher.mock.calls.length).toBeLessThanOrEqual(1);
      const after = fetcher.mock.calls.length;
      await advance(10_000);
      expect(fetcher).toHaveBeenCalledTimes(after);
    });

    it('runs no timer while the query is switched off, and starts it when it is switched on', async () => {
      const { fetcher, hook } = await setup({ feedInterval: 1000, enabled: false });
      await advance(5000);
      expect(fetcher).not.toHaveBeenCalled();

      await hook.rerender({ options: { feedInterval: 1000, enabled: true } });
      await advance(0);
      expect(fetcher).toHaveBeenCalledTimes(1);
      await advance(1000);
      expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('skips a tick while the app is in the background', async () => {
      const { fetcher } = await setup({ feedInterval: 1000 });
      await advance(0);
      focusManager.setFocused(false);
      await advance(5000);
      expect(fetcher).toHaveBeenCalledTimes(1);

      focusManager.setFocused(true);
      await advance(1000);
      expect(fetcher.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it('ignores an interval that is not a positive number', async () => {
      for (const feedInterval of [0, -5, Number.NaN]) {
        const { fetcher, hook } = await setup({ feedInterval });
        await advance(0);
        await advance(60_000);
        expect(fetcher).toHaveBeenCalledTimes(1);
        await hook.unmount();
      }
    });

    it('clears the timer when the screen goes away', async () => {
      const { fetcher, hook } = await setup({ feedInterval: 1000 });
      await advance(0);
      await hook.unmount();
      await advance(10_000);
      expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('cannot be given a timer through TanStack\'s own option', async () => {
      const { fetcher } = await setup({ refetchInterval: 1000 } as never);
      await advance(0);
      await advance(10_000);
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
  });
});
