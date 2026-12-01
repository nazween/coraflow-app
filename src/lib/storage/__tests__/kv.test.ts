import AsyncStorage from '@react-native-async-storage/async-storage';

import { StorageError } from '../errors';
import { isDeviceKey, kv } from '../kv';

const raw = (name: string) => AsyncStorage.getItem(`coraflow:${name}`);

describe('kv', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('get, set and remove', () => {
    it('stores JSON under the coraflow: prefix', async () => {
      await kv.set('profile', { a: 1, list: ['x', 'y'] });

      expect(await raw('profile')).toBe('{"a":1,"list":["x","y"]}');
      expect(await AsyncStorage.getItem('profile')).toBeNull();
    });

    it.each([
      ['an object', { a: 1, nested: { b: [true, null] } }],
      ['an array', [1, 'two', { three: 3 }]],
      ['a string', 'plain text'],
      ['a number', 12.5],
      ['zero', 0],
      ['false', false],
      ['an empty string', ''],
    ])('round-trips %s', async (_label, value) => {
      await kv.set('value', value);
      expect(await kv.get('value')).toEqual(value);
    });

    it('returns null for a missing key and the fallback when one is given', async () => {
      expect(await kv.get('missing')).toBeNull();
      expect(await kv.get('missing', 'fallback')).toBe('fallback');
      expect(await kv.get('missing', { n: 1 })).toEqual({ n: 1 });
    });

    it('keeps a stored falsy value instead of using the fallback', async () => {
      await kv.set('flag', false);
      await kv.set('count', 0);

      expect(await kv.get('flag', true)).toBe(false);
      expect(await kv.get('count', 9)).toBe(0);
    });

    it('returns the fallback (or null) for stored text that is not JSON', async () => {
      await AsyncStorage.setItem('coraflow:broken', '{not json');

      expect(await kv.get('broken')).toBeNull();
      expect(await kv.get('broken', 'safe')).toBe('safe');
    });

    it('returns the fallback when the read itself fails', async () => {
      (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('disk'));

      expect(await kv.get('anything', 'safe')).toBe('safe');
    });

    it('removes a key, and removing a missing key is fine', async () => {
      await kv.set('gone', 1);
      await kv.remove('gone');
      await kv.remove('never-existed');

      expect(await kv.get('gone')).toBeNull();
      expect(await raw('gone')).toBeNull();
    });

    it('treats setting undefined as removing the key', async () => {
      await kv.set('maybe', 'here');
      await kv.set('maybe', undefined);

      expect(await raw('maybe')).toBeNull();
    });

    it('rejects an empty key', async () => {
      await expect(kv.get('')).resolves.toBeNull();
      await expect(kv.set('', 1)).rejects.toBeInstanceOf(StorageError);
      await expect(kv.remove('')).rejects.toBeInstanceOf(StorageError);
    });
  });

  describe('errors', () => {
    it('reports a failed write without the value in the error', async () => {
      (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('full: value-that-must-not-leak'));

      const failure = (await kv.set('draft', 'value-that-must-not-leak').catch((e: unknown) => e)) as StorageError;

      expect(failure).toBeInstanceOf(StorageError);
      expect(failure).toMatchObject({ area: 'kv', operation: 'write', slot: 'draft' });
      expect(`${failure.message}\n${failure.stack}`).not.toContain('must-not-leak');
    });

    it('reports a value that cannot be turned into JSON', async () => {
      const circular: Record<string, unknown> = {};
      circular.self = circular;

      await expect(kv.set('loop', circular)).rejects.toMatchObject({ operation: 'serialise' });
    });
  });

  describe('clearUser', () => {
    it('removes user-scoped keys and keeps the device-scoped ones', async () => {
      await kv.set('deviceId', 'dev-1');
      await kv.set('handoffDone', true);
      await kv.set('theme', 'dark');
      await kv.set('haptics', false);
      await kv.set('device.anything', 1);
      await kv.set('me', { id: 1 });
      await kv.set('draft.gate_pass.1', { a: 1 });
      await kv.set('whatever', 'x');

      await kv.clearUser();

      expect(await kv.get('deviceId')).toBe('dev-1');
      expect(await kv.get('handoffDone')).toBe(true);
      expect(await kv.get('theme')).toBe('dark');
      expect(await kv.get('haptics')).toBe(false);
      expect(await kv.get('device.anything')).toBe(1);
      expect(await kv.get('me')).toBeNull();
      expect(await kv.get('draft.gate_pass.1')).toBeNull();
      expect(await kv.get('whatever')).toBeNull();
    });

    it('leaves keys that do not belong to this layer alone', async () => {
      await AsyncStorage.setItem('REACT_QUERY_OFFLINE_CACHE', '{}');
      await AsyncStorage.setItem('coraflow-lookalike', 'x');
      await kv.set('me', 1);

      await kv.clearUser();

      expect(await AsyncStorage.getItem('REACT_QUERY_OFFLINE_CACHE')).toBe('{}');
      expect(await AsyncStorage.getItem('coraflow-lookalike')).toBe('x');
    });

    it('is fine on an empty store and does not call multiRemove for nothing', async () => {
      await expect(kv.clearUser()).resolves.toBeUndefined();
      expect(AsyncStorage.multiRemove).not.toHaveBeenCalled();
    });

    it('reports a failed removal as a storage error', async () => {
      await kv.set('me', 1);
      (AsyncStorage.multiRemove as jest.Mock).mockRejectedValueOnce(new Error('disk'));

      await expect(kv.clearUser()).rejects.toBeInstanceOf(StorageError);
    });
  });

  describe('isDeviceKey', () => {
    it.each(['deviceId', 'handoffDone', 'theme', 'haptics', 'device.pushPrefs', 'theme.mode', 'haptics.enabled'])(
      'treats %s as device-scoped',
      (name) => {
        expect(isDeviceKey(name)).toBe(true);
      },
    );

    it.each(['me', 'draft.x', 'deviceIdentity', 'themeish', 'hapticsOff', 'Theme'])('treats %s as user-scoped', (name) => {
      expect(isDeviceKey(name)).toBe(false);
    });
  });
});
