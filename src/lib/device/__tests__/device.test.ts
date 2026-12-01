import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { kv } from '@/lib/storage/kv';

import { buildDeviceInfo, getDeviceId, getDeviceInfo } from '../device';

// The app environment is fixed here so that the tests do not depend on the Expo config.
jest.mock('@/env', () => ({
  env: { apiBase: 'https://portal.example.test/api/v1', webBase: 'https://portal.example.test', appVersion: '3.1.4', buildNumber: '201', platform: 'ios' },
}));

// What the server accepts for device.id (task F-BE-02): letters, digits, "_" and "-", at most 64.
const SERVER_ID_RULE = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('getDeviceId', () => {
  it('creates a random uuid once and keeps it in the key-value store', async () => {
    const id = await getDeviceId();

    expect(id).toMatch(UUID);
    expect(id).toMatch(SERVER_ID_RULE);
    expect(Crypto.randomUUID).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem('coraflow:deviceId')).toBe(JSON.stringify(id));
  });

  it('answers with the same id every time', async () => {
    const first = await getDeviceId();
    const second = await getDeviceId();
    const third = await getDeviceId();

    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(Crypto.randomUUID).toHaveBeenCalledTimes(1);
  });

  it('gives one id to calls that start at the same moment, and writes it once', async () => {
    const ids = await Promise.all([getDeviceId(), getDeviceId(), getDeviceId(), getDeviceId()]);

    expect(new Set(ids).size).toBe(1);
    expect(Crypto.randomUUID).toHaveBeenCalledTimes(1);
    const writes = (AsyncStorage.setItem as jest.Mock).mock.calls.filter(([key]) => key === 'coraflow:deviceId');
    expect(writes).toHaveLength(1);
  });

  it('reuses an id that is already stored, for example from an earlier launch', async () => {
    await kv.set('deviceId', 'existing-device-id');

    expect(await getDeviceId()).toBe('existing-device-id');
    expect(Crypto.randomUUID).not.toHaveBeenCalled();
  });

  it('survives sign-out: kv.clearUser() keeps the device id', async () => {
    const id = await getDeviceId();

    await kv.clearUser();

    expect(await getDeviceId()).toBe(id);
  });

  it.each([['an empty string', ''], ['a number', 42], ['an object', { id: 'x' }], ['text the server would refuse', 'has spaces!'], ['text that is too long', 'a'.repeat(65)]])(
    'replaces a stored value that is %s',
    async (_label, bad) => {
      await kv.set('deviceId', bad);

      const id = await getDeviceId();

      expect(id).toMatch(UUID);
      expect(await getDeviceId()).toBe(id);
    },
  );

  it('still answers, and answers the same, when the key-value store cannot be written', async () => {
    const setItem = AsyncStorage.setItem as jest.Mock;
    const working = setItem.getMockImplementation() as (...args: unknown[]) => Promise<unknown>;
    setItem.mockRejectedValue(new Error('disk full'));
    let first: string;
    let second: string;
    try {
      first = await getDeviceId();
      second = await getDeviceId();
    } finally {
      setItem.mockImplementation(working);
    }

    expect(first).toMatch(UUID);
    expect(second).toBe(first);
    // Once storage works again the id that was handed out is the one that gets kept.
    expect(await getDeviceId()).toBe(first);
    expect(await AsyncStorage.getItem('coraflow:deviceId')).toBe(JSON.stringify(first));
  });
});

describe('getDeviceInfo', () => {
  it('returns the object the sign-in call sends as "device"', async () => {
    const info = await getDeviceInfo();

    expect(info).toEqual({
      id: await getDeviceId(),
      name: 'Mock Phone',
      platform: 'ios',
      app_version: '3.0.0',
      os_version: '26.0',
    });
    expect(Object.keys(info).sort()).toEqual(['app_version', 'id', 'name', 'os_version', 'platform']);
  });

  it('uses the device id from getDeviceId', async () => {
    await kv.set('deviceId', 'my-device-1');

    expect((await getDeviceInfo()).id).toBe('my-device-1');
  });

  it('carries no credential: only the five documented fields', async () => {
    const text = JSON.stringify(await getDeviceInfo());

    expect(text).not.toMatch(/token|secret|password/i);
  });
});

describe('buildDeviceInfo', () => {
  const base = { id: 'dev-1', platform: 'android' as const, modelName: 'Pixel 9', brand: 'Acme', osVersion: '15', nativeAppVersion: '3.0.2', configAppVersion: '3.0.0' };

  it('maps the facts onto the five fields', () => {
    expect(buildDeviceInfo(base)).toEqual({ id: 'dev-1', name: 'Pixel 9', platform: 'android', app_version: '3.0.2', os_version: '15' });
  });

  it('reports the platform it is given', () => {
    expect(buildDeviceInfo({ ...base, platform: 'ios' }).platform).toBe('ios');
  });

  it('uses the version of the installed binary and falls back to the Expo config, then to 0.0.0', () => {
    expect(buildDeviceInfo({ ...base, nativeAppVersion: null }).app_version).toBe('3.0.0');
    expect(buildDeviceInfo({ ...base, nativeAppVersion: '', configAppVersion: '3.1.4' }).app_version).toBe('3.1.4');
    expect(buildDeviceInfo({ ...base, nativeAppVersion: undefined, configAppVersion: undefined }).app_version).toBe('0.0.0');
  });

  it('names the phone by its model, then by its maker, then by a plain word', () => {
    expect(buildDeviceInfo({ ...base, modelName: null }).name).toBe('Acme');
    expect(buildDeviceInfo({ ...base, modelName: '  ', brand: null }).name).toBe('Phone');
    expect(buildDeviceInfo({ ...base, modelName: undefined, brand: undefined }).name).toBe('Phone');
  });

  it('never takes the name the owner gave the phone: there is no input for it', () => {
    // DeviceFacts has no deviceName field; a stray one is ignored.
    const info = buildDeviceInfo({ ...base, deviceName: 'Someone’s own phone name' } as typeof base);

    expect(JSON.stringify(info)).not.toContain('own phone name');
  });

  it('cuts every text to the length the server accepts', () => {
    const info = buildDeviceInfo({ ...base, modelName: 'N'.repeat(200), osVersion: '1'.repeat(40), nativeAppVersion: '9'.repeat(40) });

    expect(info.name).toHaveLength(80);
    expect(info.os_version).toHaveLength(20);
    expect(info.app_version).toHaveLength(20);
  });

  it('gives os_version as null when the system version is not known', () => {
    expect(buildDeviceInfo({ ...base, osVersion: null }).os_version).toBeNull();
    expect(buildDeviceInfo({ ...base, osVersion: undefined }).os_version).toBeNull();
    expect(buildDeviceInfo({ ...base, osVersion: '' }).os_version).toBeNull();
  });
});
