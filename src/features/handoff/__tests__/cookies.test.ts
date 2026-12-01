import { NativeModules } from 'react-native';

import { CLEAR_TIMEOUT_MS, clearPortalCookies } from '../cookies';

type Mutable = { Networking?: { clearCookies?: unknown } };
const modules = NativeModules as unknown as Mutable;
let original: Mutable['Networking'];

beforeEach(() => {
  original = modules.Networking;
});

afterEach(() => {
  modules.Networking = original;
  jest.useRealTimers();
});

describe('clearPortalCookies', () => {
  it('asks React Native to clear the cookies and resolves when it answers', async () => {
    const clearCookies = jest.fn((done: (cleared: boolean) => void) => done(true));
    modules.Networking = { clearCookies };

    await expect(clearPortalCookies()).resolves.toBeUndefined();
    expect(clearCookies).toHaveBeenCalledTimes(1);
  });

  it('resolves when the app has no such module', async () => {
    modules.Networking = undefined;
    await expect(clearPortalCookies()).resolves.toBeUndefined();
  });

  it('resolves when the module has no clearCookies', async () => {
    modules.Networking = {};
    await expect(clearPortalCookies()).resolves.toBeUndefined();
  });

  it('resolves when clearing throws', async () => {
    modules.Networking = {
      clearCookies: () => {
        throw new Error('native error');
      },
    };
    await expect(clearPortalCookies()).resolves.toBeUndefined();
  });

  it('gives up when the answer never comes', async () => {
    jest.useFakeTimers();
    modules.Networking = { clearCookies: jest.fn() };

    const pending = clearPortalCookies();
    await jest.advanceTimersByTimeAsync(CLEAR_TIMEOUT_MS);

    await expect(pending).resolves.toBeUndefined();
  });
});
