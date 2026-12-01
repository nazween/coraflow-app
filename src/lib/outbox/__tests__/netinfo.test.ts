import { createNetInfoMonitor, isOnlineState } from '../netinfo';
import type { NetInfoLike, NetState } from '../netinfo';

function fakeNetInfo(initial: NetState) {
  let listener: ((state: NetState) => void) | null = null;
  const netInfo: NetInfoLike = {
    fetch: jest.fn(async () => initial),
    addEventListener: jest.fn((next) => {
      listener = next;
      return () => {
        listener = null;
      };
    }),
  };
  return { netInfo, emit: (state: NetState) => listener?.(state) };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('isOnlineState', () => {
  it('is online unless NetInfo says there is no connection at all', () => {
    expect(isOnlineState({ isConnected: true })).toBe(true);
    expect(isOnlineState({ isConnected: null })).toBe(true);
    expect(isOnlineState({ isConnected: false })).toBe(false);
  });

  it('ignores the "internet reachable" guess, which a resort network can get wrong', () => {
    expect(isOnlineState({ isConnected: true, isInternetReachable: false })).toBe(true);
    expect(isOnlineState({ isConnected: true, isInternetReachable: null })).toBe(true);
  });
});

describe('createNetInfoMonitor', () => {
  it('assumes online until NetInfo has answered', () => {
    const { netInfo } = fakeNetInfo({ isConnected: false });
    expect(createNetInfoMonitor(netInfo).isOnline()).toBe(true);
  });

  it('follows the first reading and every change', async () => {
    const { netInfo, emit } = fakeNetInfo({ isConnected: false });
    const monitor = createNetInfoMonitor(netInfo);
    monitor.isOnline();
    await settle();
    expect(monitor.isOnline()).toBe(false);
    emit({ isConnected: true });
    expect(monitor.isOnline()).toBe(true);
  });

  it('tells subscribers when the phone goes offline and comes back, not on repeats', async () => {
    const { netInfo, emit } = fakeNetInfo({ isConnected: true });
    const monitor = createNetInfoMonitor(netInfo);
    const heard = jest.fn();
    const stop = monitor.subscribe(heard);
    await settle();
    expect(heard).not.toHaveBeenCalled(); // already online

    emit({ isConnected: false });
    emit({ isConnected: false });
    emit({ isConnected: true });
    expect(heard.mock.calls).toEqual([[false], [true]]);

    stop();
    emit({ isConnected: false });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(netInfo.addEventListener).toHaveBeenCalledTimes(1);
  });

  it('keeps going when NetInfo cannot answer', async () => {
    const netInfo: NetInfoLike = {
      fetch: jest.fn(async () => {
        throw new Error('no native module');
      }),
      addEventListener: jest.fn(() => () => undefined),
    };
    const monitor = createNetInfoMonitor(netInfo);
    expect(monitor.isOnline()).toBe(true);
    await settle();
    expect(monitor.isOnline()).toBe(true);
  });

  it('works with the NetInfo mock of the test setup', () => {
    expect(createNetInfoMonitor().isOnline()).toBe(true);
  });
});
