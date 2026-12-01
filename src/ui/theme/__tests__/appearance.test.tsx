/**
 * The Appearance choice (X-APP-01): System, Light or Dark, kept on the phone and handed to ThemeProvider and to the phone itself.
 * Storage is the project's AsyncStorage mock (emptied after every test by jest.setup.ts).
 */
import React from 'react';
import { Appearance, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';

import { kv } from '@/lib/storage/kv';

import { ThemeProvider, useTheme } from '..';
import {
  APPEARANCE_KEY,
  APPEARANCE_RESTORE_LIMIT_MS,
  getAppearance,
  isAppearanceReady,
  resetAppearanceForTests,
  resolveScheme,
  restoreAppearance,
  setAppearance,
  useAppearance,
  useAppearanceReady,
} from '../appearance';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));
jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated'),
  __esModule: true,
  useReducedMotion: jest.fn(() => false),
}));
jest.mock('expo-font', () => ({ loadAsync: jest.fn(async () => undefined) }));

const systemScheme = useColorScheme as unknown as jest.Mock;
let phone: jest.SpyInstance;

beforeEach(() => {
  resetAppearanceForTests();
  systemScheme.mockReturnValue('light');
  phone = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function wrapper(props: Partial<React.ComponentProps<typeof ThemeProvider>> = {}) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <ThemeProvider {...props}>{children}</ThemeProvider>;
  };
}

async function schemeIn(props: Partial<React.ComponentProps<typeof ThemeProvider>> = {}) {
  const hook = await renderHook(() => useTheme().scheme, { wrapper: wrapper(props) });
  await act(async () => {});
  return hook;
}

describe('the default', () => {
  it('is System: nothing stored, nothing handed to the phone, and the app follows the phone as before', async () => {
    expect(getAppearance()).toBe('system');
    await expect(restoreAppearance()).resolves.toBe('system');
    expect(isAppearanceReady()).toBe(true);
    expect(await kv.get(APPEARANCE_KEY)).toBeNull();
    expect(phone).not.toHaveBeenCalled();

    const { result, rerender } = await schemeIn();
    expect(result.current).toBe('light');
    systemScheme.mockReturnValue('dark');
    await rerender({});
    expect(result.current).toBe('dark');
  });

  it('treats an unknown or damaged stored value as System', async () => {
    await kv.set(APPEARANCE_KEY, 'sepia');
    await expect(restoreAppearance()).resolves.toBe('system');
    expect(phone).not.toHaveBeenCalled();
  });

  it('resolveScheme: Light and Dark are used as they are, System takes the phone and treats anything unknown as light', () => {
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('system', 'unspecified')).toBe('light');
  });
});

describe('choosing', () => {
  it('Dark on a phone in Light mode changes the scheme ThemeProvider gives to children, and tells the phone', async () => {
    const { result } = await schemeIn();
    expect(result.current).toBe('light');
    await act(async () => {
      await setAppearance('dark');
    });
    expect(result.current).toBe('dark');
    expect(phone).toHaveBeenLastCalledWith('dark');
  });

  it('Light on a phone in Dark mode changes it the other way', async () => {
    systemScheme.mockReturnValue('dark');
    const { result } = await schemeIn();
    expect(result.current).toBe('dark');
    await act(async () => {
      await setAppearance('light');
    });
    expect(result.current).toBe('light');
    expect(phone).toHaveBeenLastCalledWith('light');
  });

  it('a Light or Dark choice ignores the phone, even when the phone then changes', async () => {
    await act(async () => {
      await setAppearance('light');
    });
    systemScheme.mockReturnValue('dark');
    const { result } = await schemeIn();
    expect(result.current).toBe('light');
  });

  it('applies at once: the scheme changes in the same update, before the choice has been stored', async () => {
    const { result } = await schemeIn();
    let stored: Promise<boolean> | undefined;
    await act(async () => {
      stored = setAppearance('dark');
    });
    expect(result.current).toBe('dark');
    await expect(stored).resolves.toBe(true);
  });

  it('the scheme prop of ThemeProvider (previews and tests) still wins', async () => {
    await act(async () => {
      await setAppearance('dark');
    });
    const { result } = await schemeIn({ scheme: 'light' });
    expect(result.current).toBe('light');
  });

  it('useAppearance follows the choice', async () => {
    const { result } = await renderHook(() => useAppearance());
    expect(result.current).toBe('system');
    await act(async () => {
      await setAppearance('light');
    });
    expect(result.current).toBe('light');
  });

  it('refuses a value that is not a choice', async () => {
    await expect(setAppearance('sepia' as never)).resolves.toBe(false);
    expect(getAppearance()).toBe('system');
    expect(phone).not.toHaveBeenCalled();
  });
});

describe('System again', () => {
  it('clears the override: the stored item is removed, the phone is told to follow the system, and the app follows it', async () => {
    systemScheme.mockReturnValue('light');
    const { result, rerender } = await schemeIn();
    await act(async () => {
      await setAppearance('dark');
    });
    expect(result.current).toBe('dark');
    expect(await kv.get(APPEARANCE_KEY)).toBe('dark');

    await act(async () => {
      await setAppearance('system');
    });
    expect(await kv.get(APPEARANCE_KEY)).toBeNull();
    // React Native 0.86 spells "follow the phone" 'unspecified'.
    expect(phone).toHaveBeenLastCalledWith('unspecified');
    await rerender({});
    expect(result.current).toBe('light');
    systemScheme.mockReturnValue('dark');
    await rerender({});
    expect(result.current).toBe('dark');
  });
});

describe('remembering', () => {
  it('stores the choice on the phone under a device-scoped name', async () => {
    await act(async () => {
      await setAppearance('dark');
    });
    expect(APPEARANCE_KEY.startsWith('device.')).toBe(true);
    expect(await kv.get(APPEARANCE_KEY)).toBe('dark');
  });

  it('survives a remount: a fresh launch reads the choice back, tells the phone and starts in it', async () => {
    await act(async () => {
      await setAppearance('dark');
    });

    // A new launch: the module state is gone, the storage stays.
    resetAppearanceForTests();
    phone.mockClear();
    expect(getAppearance()).toBe('system');

    await act(async () => {
      await expect(restoreAppearance()).resolves.toBe('dark');
    });
    expect(phone).toHaveBeenCalledWith('dark');
    const { result } = await schemeIn();
    expect(result.current).toBe('dark');
  });

  it('survives sign-out: kv.clearUser() keeps it', async () => {
    await act(async () => {
      await setAppearance('light');
    });
    await kv.set('somethingOfThePerson', 1);
    await kv.clearUser();
    expect(await kv.get(APPEARANCE_KEY)).toBe('light');
    expect(await kv.get('somethingOfThePerson')).toBeNull();
  });

  it('is never sent anywhere: the only thing written is the key-value item', async () => {
    const setItem = jest.spyOn(AsyncStorage, 'setItem');
    await act(async () => {
      await setAppearance('dark');
    });
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem.mock.calls[0][0]).toBe(`coraflow:${APPEARANCE_KEY}`);
  });

  it('two quick taps leave the last choice stored', async () => {
    await act(async () => {
      const first = setAppearance('dark');
      const second = setAppearance('light');
      await Promise.all([first, second]);
    });
    expect(getAppearance()).toBe('light');
    expect(await kv.get(APPEARANCE_KEY)).toBe('light');
  });

  it('keeps the choice for this run and says so when the phone refuses to store it', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    const { result } = await schemeIn();
    let saved: boolean | undefined;
    await act(async () => {
      saved = await setAppearance('dark');
    });
    expect(saved).toBe(false);
    expect(getAppearance()).toBe('dark');
    expect(result.current).toBe('dark');
  });

  it('shares one read between callers', async () => {
    const getItem = jest.spyOn(AsyncStorage, 'getItem');
    await Promise.all([restoreAppearance(), restoreAppearance()]);
    await restoreAppearance();
    expect(getItem).toHaveBeenCalledTimes(1);
  });

  it('a choice made before the stored one was read stays; the late read does not undo it', async () => {
    await kv.set(APPEARANCE_KEY, 'dark');
    const restoring = restoreAppearance();
    await setAppearance('light');
    await expect(restoring).resolves.toBe('light');
    expect(getAppearance()).toBe('light');
  });
});

describe('launch', () => {
  it('is ready only after the stored choice has been read', async () => {
    await kv.set(APPEARANCE_KEY, 'dark');
    const { result } = await renderHook(() => useAppearanceReady());
    expect(result.current).toBe(false);
    await act(async () => {
      await restoreAppearance();
    });
    expect(result.current).toBe(true);
  });

  it('does not stay blank when the storage hangs: after the limit it starts on System', async () => {
    jest.useFakeTimers();
    jest.spyOn(AsyncStorage, 'getItem').mockImplementation(() => new Promise(() => undefined));
    const restoring = restoreAppearance();
    expect(isAppearanceReady()).toBe(false);
    await jest.advanceTimersByTimeAsync(APPEARANCE_RESTORE_LIMIT_MS);
    await expect(restoring).resolves.toBe('system');
    expect(isAppearanceReady()).toBe(true);
    expect(phone).not.toHaveBeenCalled();
  });

  it('is ready at once for a person who chooses before the read has finished', async () => {
    await act(async () => {
      await setAppearance('dark');
    });
    expect(isAppearanceReady()).toBe(true);
  });
});
