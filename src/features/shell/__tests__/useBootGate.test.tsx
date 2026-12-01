import { act, renderHook } from '@testing-library/react-native';

import { env } from '@/env';
import { apiEvents } from '@/lib/api';
import { parseAppSettings, type AppSettings, type SessionStatus } from '@/lib/auth';
import { resetAuthForTests, useSessionStore } from '@/lib/auth/session';

import { setNetMonitorForTests } from '../network';
import { flagUpgradeRequired, resetUpgradeForTests } from '../upgrade';
import { HANDOFF_ONLINE_WAIT_MS, SETTINGS_GRACE_MS, useBootGate } from '../useBootGate';
import { refreshSettings, resetSettingsForTests } from '../useSettings';

const mockRun = jest.fn();
jest.mock('@/features/handoff', () => ({
  useHandoff: () => ({ status: 'idle', run: mockRun }),
}));

const settings = (over: Record<string, unknown> = {}): AppSettings =>
  parseAppSettings({ min_supported: { ios: '0.0.0', android: '0.0.0' }, mode: 'native', ...over }) as AppSettings;

const setStatus = (status: SessionStatus) =>
  act(() => {
    useSessionStore.setState({ status });
  });

const settle = async (ms = 0) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

let online = true;
let onlineListeners: ((online: boolean) => void)[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  resetAuthForTests();
  resetSettingsForTests();
  resetUpgradeForTests();
  apiEvents.clear();
  mockRun.mockReset();
  mockRun.mockResolvedValue('none');
  online = true;
  onlineListeners = [];
  setNetMonitorForTests({
    isOnline: () => online,
    subscribe: (listener) => {
      onlineListeners.push(listener);
      return () => {
        onlineListeners = onlineListeners.filter((l) => l !== listener);
      };
    },
  });
});

afterEach(() => {
  jest.useRealTimers();
  setNetMonitorForTests(null);
});

describe('the boot gate hook', () => {
  it('shows the splash while the session boots, then the signed-in destination', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    const { result } = await renderHook(() => useBootGate());
    expect(result.current).toBe('splash');
    await setStatus('signedIn');
    expect(result.current).toBe('signedIn');
    expect(mockRun).not.toHaveBeenCalled();
  });

  it('awaits the launch hand-off before it decides "signed out" (splash meanwhile)', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    let finish: (value: string) => void = () => undefined;
    mockRun.mockImplementation(() => new Promise((resolve) => (finish = resolve)));

    const { result } = await renderHook(() => useBootGate());
    await setStatus('signedOut');
    await settle(0);
    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(result.current).toBe('splash');

    await act(async () => {
      finish('none');
    });
    expect(result.current).toBe('signedOut');
  });

  it('a hand-off that signs the person in lands on signed in, never on the sign-in screen', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    const seen: string[] = [];
    let finish: (value: string) => void = () => undefined;
    mockRun.mockImplementation(() => new Promise((resolve) => (finish = resolve)));

    const { result } = await renderHook(() => {
      const destination = useBootGate();
      seen.push(destination);
      return destination;
    });
    await setStatus('signedOut');
    await settle(0);
    // The hand-off's acceptLogin moves the session while run() is still pending.
    await setStatus('signedIn');
    expect(result.current).toBe('signedIn');
    await act(async () => {
      finish('signed_in');
    });
    expect(result.current).toBe('signedIn');
    expect(seen).not.toContain('signedOut');
  });

  it('runs the hand-off once: a later sign-out goes straight to the sign-in screen', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    const { result } = await renderHook(() => useBootGate());
    await setStatus('signedOut');
    await settle(0);
    expect(result.current).toBe('signedOut');
    await setStatus('signedIn');
    await setStatus('signedOut');
    await settle(0);
    expect(result.current).toBe('signedOut');
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it('does not run the hand-off for a phone that boots with a session', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    await renderHook(() => useBootGate());
    await setStatus('locked');
    await setStatus('signedOut');
    await settle(0);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it('waits up to 3 s for a connection before the hand-off uses its one chance', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    online = false;
    await renderHook(() => useBootGate());
    await setStatus('signedOut');
    await settle(HANDOFF_ONLINE_WAIT_MS - 100);
    expect(mockRun).not.toHaveBeenCalled();
    await settle(200);
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it('runs the hand-off as soon as the connection returns', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    online = false;
    await renderHook(() => useBootGate());
    await setStatus('signedOut');
    await settle(500);
    expect(mockRun).not.toHaveBeenCalled();
    await act(async () => {
      onlineListeners.forEach((listener) => listener(true));
    });
    await settle(0);
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it('holds the splash until the settings are read, and starts on defaults after 2.5 s without them', async () => {
    const { result } = await renderHook(() => useBootGate());
    await setStatus('signedIn');
    expect(result.current).toBe('splash');
    await settle(SETTINGS_GRACE_MS - 100);
    expect(result.current).toBe('splash');
    await settle(200);
    expect(result.current).toBe('signedIn');
  });

  it('settings mode "web" sends every state to the web screen', async () => {
    await refreshSettings({ fetcher: async () => settings({ mode: 'web' }) });
    const { result } = await renderHook(() => useBootGate());
    await setStatus('signedIn');
    expect(result.current).toBe('web');
    await setStatus('signedOut');
    await settle(0);
    expect(result.current).toBe('web');
  });

  it('a settings change to web mode moves a signed-in phone to the web screen', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    const { result } = await renderHook(() => useBootGate());
    await setStatus('signedIn');
    expect(result.current).toBe('signedIn');
    await act(async () => {
      await refreshSettings({ fetcher: async () => settings({ mode: 'web' }), force: true });
    });
    expect(result.current).toBe('web');
  });

  it('a version below the minimum goes to the update screen', async () => {
    await refreshSettings({ fetcher: async () => settings({ min_supported: { ios: '99.0.0', android: '99.0.0' } }) });
    const { result } = await renderHook(() => useBootGate());
    await setStatus('signedIn');
    expect(env.appVersion).not.toBe('99.0.0');
    expect(result.current).toBe('update');
  });

  it('an app:upgrade event (a 426) goes to the update screen, and stays there', async () => {
    await refreshSettings({ fetcher: async () => settings() });
    const { result } = await renderHook(() => useBootGate());
    await setStatus('signedIn');
    expect(result.current).toBe('signedIn');
    await act(async () => {
      flagUpgradeRequired();
    });
    expect(result.current).toBe('update');
    await setStatus('signedOut');
    expect(result.current).toBe('update');
  });
});
