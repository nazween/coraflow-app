import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import { MAX_PENDING_LOGOUTS, stored, type PendingLogout } from '../stored';

const rawSecure = (name: string) => SecureStore.getItemAsync(`coraflow.${name}`);

function entry(n: number, extra: Partial<PendingLogout> = {}): PendingLogout {
  return { token: `token-${n}`, deviceId: 'device-1', userId: `TEST000${n}`, endedAt: 1_700_000_000_000 + n, ...extra };
}

describe('stored: text slots', () => {
  it.each([
    ['token', stored.token, 'token'],
    ['lastStaffId', stored.lastStaffId, 'lastStaffId'],
    ['lastUserName', stored.lastUserName, 'lastUserName'],
  ] as const)('%s reads, writes and clears its own secure key', async (_label, slot, key) => {
    expect(await slot.get()).toBeNull();

    await slot.set('some value');
    expect(await slot.get()).toBe('some value');
    expect(await rawSecure(key)).toBe('some value');

    await slot.clear();
    expect(await slot.get()).toBeNull();
    expect(await rawSecure(key)).toBeNull();
  });

  it('treats an empty value as clearing the slot', async () => {
    await stored.token.set('abc');
    await stored.token.set('');

    expect(await stored.token.get()).toBeNull();
  });
});

describe('stored: flags', () => {
  it.each([
    ['biometricEnabled', stored.biometricEnabled],
    ['sharedMode', stored.sharedMode],
  ] as const)('%s defaults to false and keeps what was set', async (key, flag) => {
    expect(await flag.get()).toBe(false);

    await flag.set(true);
    expect(await flag.get()).toBe(true);
    expect(await rawSecure(key)).not.toBeNull();

    await flag.set(false);
    expect(await flag.get()).toBe(false);
    expect(await rawSecure(key)).toBeNull();
  });

  it('keeps handoffDone in the device-scoped key-value store', async () => {
    expect(await stored.handoffDone.get()).toBe(false);

    await stored.handoffDone.set(true);
    expect(await stored.handoffDone.get()).toBe(true);
    expect(await AsyncStorage.getItem('coraflow:handoffDone')).toBe('true');

    await stored.handoffDone.set(false);
    expect(await stored.handoffDone.get()).toBe(false);
  });
});

describe('stored: deviceSecret', () => {
  it('is kept per staff id under deviceSecret.<STAFFID>', async () => {
    await stored.deviceSecret.set('TEST0001', 'secret-one');
    await stored.deviceSecret.set('TEST0002', 'secret-two');

    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-one');
    expect(await stored.deviceSecret.get('TEST0002')).toBe('secret-two');
    expect(await rawSecure('deviceSecret.TEST0001')).toBe('secret-one');
    expect(await stored.deviceSecret.get('TEST0003')).toBeNull();
  });

  it('treats the staff id without regard to case or surrounding spaces', async () => {
    await stored.deviceSecret.set(' test0001 ', 'secret-one');

    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-one');
    expect(await stored.deviceSecret.get('test0001')).toBe('secret-one');
  });

  it('replaces the secret for the same staff id', async () => {
    await stored.deviceSecret.set('TEST0001', 'old');
    await stored.deviceSecret.set('TEST0001', 'new');

    expect(await stored.deviceSecret.get('TEST0001')).toBe('new');
  });

  it('clears one staff id and leaves the others', async () => {
    await stored.deviceSecret.set('TEST0001', 'a');
    await stored.deviceSecret.set('TEST0002', 'b');

    await stored.deviceSecret.clear('TEST0001');

    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
    expect(await stored.deviceSecret.get('TEST0002')).toBe('b');
  });

  it('clearAll removes every secret, including ones from staff ids that were never listed by name', async () => {
    await stored.deviceSecret.set('TEST0001', 'a');
    await stored.deviceSecret.set('TEST0002', 'b');
    await stored.deviceSecret.set('sysadmin', 'c');

    await stored.deviceSecret.clearAll();

    expect(await rawSecure('deviceSecret.TEST0001')).toBeNull();
    expect(await rawSecure('deviceSecret.TEST0002')).toBeNull();
    expect(await rawSecure('deviceSecret.SYSADMIN')).toBeNull();
    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
  });

  it('clearAll leaves other secure keys alone', async () => {
    await stored.deviceSecret.set('TEST0001', 'a');
    await secure_other('guestIdDevice.TEST0001', 'guest');

    await stored.deviceSecret.clearAll();

    expect(await rawSecure('guestIdDevice.TEST0001')).toBe('guest');
  });

  it('treats an empty secret as clearing it', async () => {
    await stored.deviceSecret.set('TEST0001', 'a');
    await stored.deviceSecret.set('TEST0001', '');

    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
  });

  it('rejects a staff id that cannot be a secure key', async () => {
    await expect(stored.deviceSecret.set('', 'a')).rejects.toMatchObject({ operation: 'validate' });
    await expect(stored.deviceSecret.set('has space', 'a')).rejects.toMatchObject({ operation: 'validate' });
    await expect(stored.deviceSecret.get('a/b')).rejects.toMatchObject({ operation: 'validate' });
  });

  it('keeps a failed secret in the index so the next wipe can try again, and then reports the failure', async () => {
    await stored.deviceSecret.set('TEST0001', 'a');
    await stored.deviceSecret.set('TEST0002', 'b');
    (SecureStore.deleteItemAsync as jest.Mock).mockImplementationOnce(async () => {
      throw new Error('keychain busy');
    });

    await expect(stored.deviceSecret.clearAll()).rejects.toMatchObject({ area: 'secure' });
    // One of the two is gone, the other is still listed.
    const left = [await rawSecure('deviceSecret.TEST0001'), await rawSecure('deviceSecret.TEST0002')].filter((v) => v !== null);
    expect(left).toHaveLength(1);

    await stored.deviceSecret.clearAll();
    expect(await rawSecure('deviceSecret.TEST0001')).toBeNull();
    expect(await rawSecure('deviceSecret.TEST0002')).toBeNull();
  });

  it('does not lose entries when several secrets are saved at the same time', async () => {
    await Promise.all(['TEST0001', 'TEST0002', 'TEST0003', 'TEST0004'].map((id) => stored.deviceSecret.set(id, `s-${id}`)));

    await stored.deviceSecret.clearAll();

    for (const id of ['TEST0001', 'TEST0002', 'TEST0003', 'TEST0004']) {
      expect(await rawSecure(`deviceSecret.${id}`)).toBeNull();
    }
  });
});

async function secure_other(name: string, value: string) {
  await SecureStore.setItemAsync(`coraflow.${name}`, value);
}

describe('stored: pendingLogouts', () => {
  it('starts empty', async () => {
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('keeps entries in the order they were added, in the secure store', async () => {
    await stored.pendingLogouts.add(entry(1));
    await stored.pendingLogouts.add(entry(2));

    expect(await stored.pendingLogouts.get()).toEqual([entry(1), entry(2)]);
    expect(JSON.parse((await rawSecure('pendingLogouts')) as string)).toEqual([entry(1), entry(2)]);
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it('holds at most five and drops the oldest first', async () => {
    expect(MAX_PENDING_LOGOUTS).toBe(5);
    for (let n = 1; n <= 7; n++) await stored.pendingLogouts.add(entry(n));

    const list = await stored.pendingLogouts.get();

    expect(list).toHaveLength(5);
    expect(list.map((e) => e.token)).toEqual(['token-3', 'token-4', 'token-5', 'token-6', 'token-7']);
  });

  it('replaces an entry that has the same token instead of listing it twice', async () => {
    await stored.pendingLogouts.add(entry(1));
    await stored.pendingLogouts.add(entry(2));
    await stored.pendingLogouts.add(entry(1, { endedAt: 5 }));

    expect(await stored.pendingLogouts.get()).toEqual([entry(2), entry(1, { endedAt: 5 })]);
  });

  it('removes one entry by its token and the key goes away with the last one', async () => {
    await stored.pendingLogouts.add(entry(1));
    await stored.pendingLogouts.add(entry(2));

    await stored.pendingLogouts.remove('token-1');
    expect(await stored.pendingLogouts.get()).toEqual([entry(2)]);

    await stored.pendingLogouts.remove('token-2');
    expect(await stored.pendingLogouts.get()).toEqual([]);
    expect(await rawSecure('pendingLogouts')).toBeNull();

    await expect(stored.pendingLogouts.remove('token-9')).resolves.toBeUndefined();
  });

  it('replace() swaps the whole list and applies the same limit', async () => {
    await stored.pendingLogouts.add(entry(1));

    await stored.pendingLogouts.replace([entry(2), entry(3)]);
    expect(await stored.pendingLogouts.get()).toEqual([entry(2), entry(3)]);

    await stored.pendingLogouts.replace(Array.from({ length: 8 }, (_v, i) => entry(i + 1)));
    expect((await stored.pendingLogouts.get()).map((e) => e.token)).toEqual(['token-4', 'token-5', 'token-6', 'token-7', 'token-8']);

    await stored.pendingLogouts.replace([]);
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('keeps every entry when several are added at the same moment', async () => {
    await Promise.all([1, 2, 3, 4, 5].map((n) => stored.pendingLogouts.add(entry(n))));

    expect((await stored.pendingLogouts.get()).map((e) => e.token).sort()).toEqual(['token-1', 'token-2', 'token-3', 'token-4', 'token-5']);
  });

  it('does not lose an add that races with a remove', async () => {
    await stored.pendingLogouts.add(entry(1));

    await Promise.all([stored.pendingLogouts.remove('token-1'), stored.pendingLogouts.add(entry(2))]);

    expect(await stored.pendingLogouts.get()).toEqual([entry(2)]);
  });

  it('accepts a number user id and an ISO date, and drops fields that are not part of an entry', async () => {
    await stored.pendingLogouts.add({ token: 't', deviceId: 'd', userId: 42, endedAt: '2026-11-22T10:00:00.000Z', extra: 'x' } as PendingLogout);

    expect(await stored.pendingLogouts.get()).toEqual([{ token: 't', deviceId: 'd', userId: 42, endedAt: '2026-11-22T10:00:00.000Z' }]);
  });

  it('refuses an entry without a token and writes nothing', async () => {
    await expect(stored.pendingLogouts.add({ ...entry(1), token: '' })).rejects.toMatchObject({ operation: 'validate' });
    await expect(stored.pendingLogouts.add({ ...entry(1), token: 5 as unknown as string })).rejects.toMatchObject({ operation: 'validate' });

    expect(await rawSecure('pendingLogouts')).toBeNull();
  });

  it('ignores unreadable stored text and malformed items', async () => {
    await SecureStore.setItemAsync('coraflow.pendingLogouts', '{oops');
    expect(await stored.pendingLogouts.get()).toEqual([]);

    await SecureStore.setItemAsync('coraflow.pendingLogouts', JSON.stringify([entry(1), { token: 9 }, null, 'text', entry(2)]));
    expect(await stored.pendingLogouts.get()).toEqual([entry(1), entry(2)]);

    await SecureStore.setItemAsync('coraflow.pendingLogouts', JSON.stringify({ not: 'a list' }));
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('a later add still works after unreadable stored text', async () => {
    await SecureStore.setItemAsync('coraflow.pendingLogouts', '{oops');

    await stored.pendingLogouts.add(entry(1));

    expect(await stored.pendingLogouts.get()).toEqual([entry(1)]);
  });

  it('keeps going after one failed write', async () => {
    (SecureStore.setItemAsync as jest.Mock).mockRejectedValueOnce(new Error('keychain busy token-1'));

    const failure = await stored.pendingLogouts.add(entry(1)).catch((e: unknown) => e);
    expect(failure).toMatchObject({ area: 'secure', operation: 'write' });
    expect(String((failure as Error).message)).not.toContain('token-1');

    await stored.pendingLogouts.add(entry(2));
    expect(await stored.pendingLogouts.get()).toEqual([entry(2)]);
  });
});
