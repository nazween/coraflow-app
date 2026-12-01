import NetInfo from '@react-native-community/netinfo';
import { act, renderHook } from '@testing-library/react-native';

import { getNetMonitor, resetNetMonitor, setNetMonitor } from '../monitor';
import { createFakeNetMonitor } from '../testing';
import { useIsOnline } from '../useIsOnline';

beforeEach(() => {
  resetNetMonitor();
});

afterAll(() => {
  resetNetMonitor();
});

type NetInfoListener = (state: { isConnected: boolean | null; isInternetReachable?: boolean | null }) => void;

/** The listener the default monitor gave to the (mocked) NetInfo. */
function netInfoListener(): NetInfoListener {
  const calls = (NetInfo.addEventListener as jest.Mock).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][0] as NetInfoListener;
}

async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

describe('useIsOnline with an injected monitor', () => {
  it('is true while the monitor says online', async () => {
    setNetMonitor(createFakeNetMonitor(true).monitor);
    const { result } = await renderHook(() => useIsOnline());
    expect(result.current).toBe(true);
  });

  it('is false while the monitor says offline', async () => {
    setNetMonitor(createFakeNetMonitor(false).monitor);
    const { result } = await renderHook(() => useIsOnline());
    expect(result.current).toBe(false);
  });

  it('re-renders when the connection goes away and when it returns', async () => {
    const net = createFakeNetMonitor(true);
    setNetMonitor(net.monitor);
    const { result } = await renderHook(() => useIsOnline());
    expect(result.current).toBe(true);

    await act(async () => net.set(false));
    expect(result.current).toBe(false);

    await act(async () => net.set(true));
    expect(result.current).toBe(true);
  });

  it('does not re-render for a repeat of the same state', async () => {
    const net = createFakeNetMonitor(true);
    setNetMonitor(net.monitor);
    let renders = 0;
    await renderHook(() => {
      renders += 1;
      return useIsOnline();
    });
    const before = renders;

    await act(async () => net.set(true));
    await act(async () => net.set(true));

    expect(renders).toBe(before);
  });

  it('stops listening when the component goes away', async () => {
    const net = createFakeNetMonitor(true);
    setNetMonitor(net.monitor);
    const { unmount } = await renderHook(() => useIsOnline());
    expect(net.listenerCount()).toBe(1);

    await unmount();

    expect(net.listenerCount()).toBe(0);
  });

  it('serves every component from the one monitor', async () => {
    const net = createFakeNetMonitor(true);
    setNetMonitor(net.monitor);
    const first = await renderHook(() => useIsOnline());
    const second = await renderHook(() => useIsOnline());
    expect(net.listenerCount()).toBe(2);

    await act(async () => net.set(false));

    expect(first.result.current).toBe(false);
    expect(second.result.current).toBe(false);
  });

  it('moves to a monitor that is set later', async () => {
    const first = createFakeNetMonitor(true);
    setNetMonitor(first.monitor);
    const { result, rerender } = await renderHook(() => useIsOnline());
    expect(result.current).toBe(true);

    setNetMonitor(createFakeNetMonitor(false).monitor);
    await rerender({});

    expect(result.current).toBe(false);
    expect(first.listenerCount()).toBe(0);
  });
});

describe('useIsOnline with the real NetInfo (mocked by jest.setup)', () => {
  it('assumes online until NetInfo has answered, then follows it', async () => {
    const { result } = await renderHook(() => useIsOnline());
    expect(result.current).toBe(true);

    await act(async () => netInfoListener()({ isConnected: false, isInternetReachable: false }));
    expect(result.current).toBe(false);

    await act(async () => netInfoListener()({ isConnected: true, isInternetReachable: true }));
    expect(result.current).toBe(true);
  });

  it('counts a connection with no proven internet as online, like the outbox does', async () => {
    const { result } = await renderHook(() => useIsOnline());

    await act(async () => netInfoListener()({ isConnected: true, isInternetReachable: false }));
    expect(result.current).toBe(true);

    await act(async () => netInfoListener()({ isConnected: null, isInternetReachable: null }));
    expect(result.current).toBe(true);
  });

  it('reads the first state with NetInfo.fetch', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({ isConnected: false, isInternetReachable: false });
    const { result } = await renderHook(() => useIsOnline());

    await settle();

    expect(result.current).toBe(false);
  });

  it('makes one monitor and one NetInfo listener for the whole app', async () => {
    (NetInfo.addEventListener as jest.Mock).mockClear();
    const first = await renderHook(() => useIsOnline());
    const second = await renderHook(() => useIsOnline());

    expect(getNetMonitor()).toBe(getNetMonitor());
    expect(NetInfo.addEventListener).toHaveBeenCalledTimes(1);
    await first.unmount();
    await second.unmount();
  });

  it('starts again from a clean monitor after resetNetMonitor()', async () => {
    const first = await renderHook(() => useIsOnline());
    await act(async () => netInfoListener()({ isConnected: false }));
    expect(first.result.current).toBe(false);
    await first.unmount();

    resetNetMonitor();
    const second = await renderHook(() => useIsOnline());

    expect(second.result.current).toBe(true);
  });
});
