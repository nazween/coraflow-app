import { act, renderHook, waitFor } from '@testing-library/react-native';

import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { resetChimeForTests } from '../chime';
import { APP_OPEN_CHIME_KEY, readAppOpenChime, writeAppOpenChime } from '../preferences';
import type { ChimeDeps } from '../types';
import { useAppOpenChime } from '../useAppOpenChime';

function createDeps(options: { failWrite?: boolean; failRead?: boolean } = {}) {
  const store = new Map<string, string>();
  const played: string[] = [];
  const deps: ChimeDeps = {
    audio: {
      async configure() {
        played.push('configure');
      },
      async createPlayer() {
        played.push('createPlayer');
        return {
          play: () => void played.push('play'),
          remove: () => void played.push('remove'),
          onFinished: () => () => undefined,
        };
      },
    },
    storage: {
      async get<T>(name: string): Promise<T | null> {
        if (options.failRead) throw new Error('unreadable');
        const text = store.get(name);
        return text === undefined ? null : (JSON.parse(text) as T);
      },
      async set(name, value) {
        if (options.failWrite) throw new Error('disk full');
        store.set(name, JSON.stringify(value));
      },
    },
  };
  return { deps, store, played };
}

beforeEach(() => {
  resetChimeForTests();
  resetToasts();
});

afterEach(() => {
  // A toast keeps a timer for its 4 seconds; none may outlive the test.
  resetToasts();
});

describe('the stored choice', () => {
  it('is a device key, so a sign-out keeps it and the app can read it before anyone signs in', () => {
    expect(APP_OPEN_CHIME_KEY).toBe('device.sound.appOpenChime');
  });

  it('is on when nothing is stored', async () => {
    const { deps } = createDeps();
    await expect(readAppOpenChime(deps)).resolves.toBe(true);
  });

  it('reads what was written', async () => {
    const { deps, store } = createDeps();
    await writeAppOpenChime(false, deps);
    expect(store.get(APP_OPEN_CHIME_KEY)).toBe('false');
    await expect(readAppOpenChime(deps)).resolves.toBe(false);
    await writeAppOpenChime(true, deps);
    await expect(readAppOpenChime(deps)).resolves.toBe(true);
  });

  it('is on for a value that is not a yes or no, and when the store cannot be read', async () => {
    const { deps, store } = createDeps();
    store.set(APP_OPEN_CHIME_KEY, JSON.stringify('no'));
    await expect(readAppOpenChime(deps)).resolves.toBe(true);

    const broken = createDeps({ failRead: true });
    await expect(readAppOpenChime(broken.deps)).resolves.toBe(true);
  });

  it('reports a write that failed, so that the screen can say so', async () => {
    const { deps } = createDeps({ failWrite: true });
    await expect(writeAppOpenChime(false, deps)).rejects.toThrow('disk full');
  });
});

describe('useAppOpenChime', () => {
  it('shows the saved choice once it has been read', async () => {
    const { deps, store } = createDeps();
    store.set(APP_OPEN_CHIME_KEY, JSON.stringify(false));
    const { result } = await renderHook(() => useAppOpenChime(deps));

    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.enabled).toBe(false);
  });

  it('is on when nothing has been saved', async () => {
    const { deps } = createDeps();
    const { result } = await renderHook(() => useAppOpenChime(deps));

    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.enabled).toBe(true);
  });

  it('saves a change, moving the switch at once', async () => {
    const { deps, store } = createDeps();
    const { result } = await renderHook(() => useAppOpenChime(deps));
    await waitFor(() => expect(result.current.loaded).toBe(true));

    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.change(false);
    });
    expect(result.current.enabled).toBe(false);
    await act(async () => pending);

    expect(store.get(APP_OPEN_CHIME_KEY)).toBe('false');
  });

  it('plays the chime once as a preview when switched on, and not when switched off', async () => {
    const { deps, played } = createDeps();
    const { result } = await renderHook(() => useAppOpenChime(deps));
    await waitFor(() => expect(result.current.loaded).toBe(true));

    await act(async () => result.current.change(false));
    expect(played).toEqual([]);

    await act(async () => result.current.change(true));
    await waitFor(() => expect(played).toEqual(['configure', 'createPlayer', 'play']));
  });

  it('puts the switch back and says so when the choice cannot be saved, and plays nothing', async () => {
    const { deps, played } = createDeps({ failWrite: true });
    const { result } = await renderHook(() => useAppOpenChime(deps));
    await waitFor(() => expect(result.current.loaded).toBe(true));

    await act(async () => result.current.change(false));

    expect(result.current.enabled).toBe(true);
    expect(toastStore.get().current).toMatchObject({ message: "Couldn't save that. Try again.", tone: 'danger' });
    expect(played).toEqual([]);
  });
});
