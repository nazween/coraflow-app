import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import { kv } from '../kv';
import { stored } from '../stored';
import { WIPE_HOOK_TIMEOUT_MS, registerWipeHook, wipeUserData } from '../wipe';

const rawSecure = (name: string) => SecureStore.getItemAsync(`coraflow.${name}`);

// Every hook a test registers is removed again, so tests do not see each other's hooks.
const cleanups: (() => void)[] = [];
function hook(name: string, fn: (options: { keepDeviceSecrets: boolean }) => void | Promise<void>) {
  const off = registerWipeHook(name, fn);
  cleanups.push(off);
  return off;
}

async function fillEverything() {
  await stored.token.set('bearer-1');
  await stored.deviceSecret.set('TEST0001', 'pin-secret');
  await stored.lastStaffId.set('TEST0001');
  await stored.lastUserName.set('Test Person');
  await stored.biometricEnabled.set(true);
  await stored.sharedMode.set(true);
  await stored.pendingLogouts.add({ token: 'old-bearer', deviceId: 'dev-1', userId: 'TEST0009', endedAt: 1_700_000_000_000 });
  await kv.set('deviceId', 'dev-1');
  await kv.set('handoffDone', true);
  await kv.set('theme', 'dark');
  await kv.set('haptics', true);
  await kv.set('me', { id: 1 });
  await kv.set('draft.gate_pass', { items: [] });
}

describe('wipeUserData', () => {
  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('a normal sign-out (keepDeviceSecrets: true)', () => {
    it('clears the token and the user-scoped key-value keys', async () => {
      await fillEverything();

      await wipeUserData({ keepDeviceSecrets: true });

      expect(await stored.token.get()).toBeNull();
      expect(await kv.get('me')).toBeNull();
      expect(await kv.get('draft.gate_pass')).toBeNull();
    });

    it('keeps the PIN secret and the last staff id and name, so the PIN works on this phone', async () => {
      await fillEverything();

      await wipeUserData({ keepDeviceSecrets: true });

      expect(await stored.deviceSecret.get('TEST0001')).toBe('pin-secret');
      expect(await stored.lastStaffId.get()).toBe('TEST0001');
      expect(await stored.lastUserName.get()).toBe('Test Person');
    });

    it('keeps everything that belongs to the phone', async () => {
      await fillEverything();

      await wipeUserData({ keepDeviceSecrets: true });

      expect(await stored.sharedMode.get()).toBe(true);
      expect(await stored.biometricEnabled.get()).toBe(true);
      expect(await kv.get('deviceId')).toBe('dev-1');
      expect(await stored.handoffDone.get()).toBe(true);
      expect(await kv.get('theme')).toBe('dark');
      expect(await kv.get('haptics')).toBe(true);
    });
  });

  describe('a shared-device wipe (keepDeviceSecrets: false)', () => {
    it('also deletes every PIN secret and the last staff id and name', async () => {
      await fillEverything();
      await stored.deviceSecret.set('TEST0002', 'another');

      await wipeUserData({ keepDeviceSecrets: false });

      expect(await stored.token.get()).toBeNull();
      expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
      expect(await stored.deviceSecret.get('TEST0002')).toBeNull();
      expect(await rawSecure('deviceSecret.TEST0001')).toBeNull();
      expect(await stored.lastStaffId.get()).toBeNull();
      expect(await stored.lastUserName.get()).toBeNull();
      expect(await kv.get('me')).toBeNull();
    });

    it('still keeps what belongs to the phone', async () => {
      await fillEverything();

      await wipeUserData({ keepDeviceSecrets: false });

      expect(await stored.sharedMode.get()).toBe(true);
      expect(await kv.get('deviceId')).toBe('dev-1');
      expect(await stored.handoffDone.get()).toBe(true);
      expect(await kv.get('theme')).toBe('dark');
    });
  });

  it.each([true, false])('never clears pendingLogouts (keepDeviceSecrets: %s)', async (keepDeviceSecrets) => {
    await fillEverything();

    await wipeUserData({ keepDeviceSecrets });

    expect(await stored.pendingLogouts.get()).toEqual([
      { token: 'old-bearer', deviceId: 'dev-1', userId: 'TEST0009', endedAt: 1_700_000_000_000 },
    ]);
  });

  it('defaults to a normal sign-out when called without options', async () => {
    await fillEverything();

    await wipeUserData();

    expect(await stored.token.get()).toBeNull();
    expect(await stored.deviceSecret.get('TEST0001')).toBe('pin-secret');
  });

  it('does not touch storage that is not its own', async () => {
    await AsyncStorage.setItem('REACT_QUERY_OFFLINE_CACHE', '{}');

    await wipeUserData({ keepDeviceSecrets: false });

    expect(await AsyncStorage.getItem('REACT_QUERY_OFFLINE_CACHE')).toBe('{}');
  });

  describe('hooks', () => {
    it('calls the registered hooks in the order they were registered, each after the one before has finished', async () => {
      const log: string[] = [];
      hook('query-cache', async () => {
        log.push('query-cache:start');
        await new Promise((resolve) => setTimeout(resolve, 5));
        log.push('query-cache:end');
      });
      hook('outbox', () => {
        log.push('outbox');
      });
      hook('files', async () => {
        log.push('files');
      });

      await wipeUserData({ keepDeviceSecrets: true });

      expect(log).toEqual(['query-cache:start', 'query-cache:end', 'outbox', 'files']);
    });

    it('passes the options to every hook', async () => {
      const seen = jest.fn();
      hook('a', seen);

      await wipeUserData({ keepDeviceSecrets: false });

      expect(seen).toHaveBeenCalledWith({ keepDeviceSecrets: false });
    });

    it('runs the hooks after the token is already gone', async () => {
      await stored.token.set('bearer-1');
      let tokenSeenByHook: string | null = 'unset';
      hook('probe', async () => {
        tokenSeenByHook = await stored.token.get();
      });

      await wipeUserData({ keepDeviceSecrets: true });

      expect(tokenSeenByHook).toBeNull();
    });

    it('resolves even if a hook throws or rejects, and the other hooks still run', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const log: string[] = [];
      hook('first', () => {
        log.push('first');
        throw new Error('secret detail that must stay out of the log');
      });
      hook('second', async () => {
        log.push('second');
        throw new Error('another secret detail');
      });
      hook('third', () => {
        log.push('third');
      });
      await stored.token.set('bearer-1');

      await expect(wipeUserData({ keepDeviceSecrets: true })).resolves.toBeUndefined();

      expect(log).toEqual(['first', 'second', 'third']);
      expect(await stored.token.get()).toBeNull();
      const logged = warn.mock.calls.flat().join('\n');
      expect(logged).toContain('first');
      expect(logged).toContain('second');
      expect(logged).not.toContain('secret detail');
    });

    it('stops waiting for a hook that never finishes and carries on', async () => {
      jest.useFakeTimers();
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const log: string[] = [];
      hook('stuck', () => new Promise<void>(() => {}));
      hook('after', () => {
        log.push('after');
      });

      const done = wipeUserData({ keepDeviceSecrets: true });
      await jest.advanceTimersByTimeAsync(WIPE_HOOK_TIMEOUT_MS + 10);
      await expect(done).resolves.toBeUndefined();

      expect(log).toEqual(['after']);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('re-registering a name replaces the hook and keeps its place in the order', async () => {
      const log: string[] = [];
      hook('a', () => {
        log.push('a-old');
      });
      hook('b', () => {
        log.push('b');
      });
      hook('a', () => {
        log.push('a-new');
      });

      await wipeUserData({ keepDeviceSecrets: true });

      expect(log).toEqual(['a-new', 'b']);
    });

    it('stops calling a hook once it is unregistered, and a stale unregister does not remove its replacement', async () => {
      const log: string[] = [];
      const offOld = hook('a', () => {
        log.push('old');
      });
      hook('a', () => {
        log.push('new');
      });
      offOld();
      const offB = hook('b', () => {
        log.push('b');
      });
      offB();

      await wipeUserData({ keepDeviceSecrets: true });

      expect(log).toEqual(['new']);
    });
  });

  describe('when a step of the wipe itself fails', () => {
    it('still does the other steps and runs the hooks, then reports the failure without any value in it', async () => {
      await stored.token.set('bearer-with-value');
      await kv.set('me', { id: 1 });
      const ran = jest.fn();
      hook('after', ran);
      (SecureStore.deleteItemAsync as jest.Mock).mockRejectedValueOnce(new Error('failed for bearer-with-value'));

      const failure = (await wipeUserData({ keepDeviceSecrets: true }).catch((e: unknown) => e)) as Error;

      expect(failure).toBeInstanceOf(Error);
      expect(failure).toMatchObject({ area: 'wipe' });
      expect(`${failure.message}\n${failure.stack}`).not.toContain('bearer-with-value');
      expect(await kv.get('me')).toBeNull();
      expect(ran).toHaveBeenCalledTimes(1);
    });
  });

  it('runs two overlapping wipes one after the other', async () => {
    const log: string[] = [];
    hook('slow', async (options) => {
      log.push(`start:${options.keepDeviceSecrets}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
      log.push(`end:${options.keepDeviceSecrets}`);
    });

    await Promise.all([wipeUserData({ keepDeviceSecrets: true }), wipeUserData({ keepDeviceSecrets: false })]);

    expect(log).toEqual(['start:true', 'end:true', 'start:false', 'end:false']);
  });
});
