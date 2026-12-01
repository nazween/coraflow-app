import * as SecureStore from 'expo-secure-store';

import { StorageError } from '../errors';
import { secure } from '../secure';

const setItem = SecureStore.setItemAsync as jest.Mock;
const getItem = SecureStore.getItemAsync as jest.Mock;
const deleteItem = SecureStore.deleteItemAsync as jest.Mock;

const SECRET_VALUE = 'bearer-value-that-must-never-leak-123';

describe('secure store', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('writes under the coraflow. namespace with the this-device-only keychain class', async () => {
    await secure.set('token', 'abc');

    expect(setItem).toHaveBeenCalledWith('coraflow.token', 'abc', {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    expect(await SecureStore.getItemAsync('coraflow.token')).toBe('abc');
  });

  it('reads and deletes through the same namespace and options', async () => {
    await secure.set('lastStaffId', 'TEST0001');

    expect(await secure.get('lastStaffId')).toBe('TEST0001');
    expect(getItem).toHaveBeenCalledWith('coraflow.lastStaffId', {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });

    await secure.delete('lastStaffId');
    expect(deleteItem).toHaveBeenCalledWith('coraflow.lastStaffId', {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    expect(await secure.get('lastStaffId')).toBeNull();
  });

  it('returns null for a name that was never written', async () => {
    expect(await secure.get('nothing.here')).toBeNull();
  });

  it('keeps names apart', async () => {
    await secure.set('a', '1');
    await secure.set('b', '2');
    await secure.delete('a');

    expect(await secure.get('a')).toBeNull();
    expect(await secure.get('b')).toBe('2');
  });

  it.each(['', 'has space', 'slash/name', 'colon:name', 'emoji\u{1F600}', 'new\nline'])(
    'rejects the name %j before touching the native store',
    async (name) => {
      await expect(secure.get(name)).rejects.toBeInstanceOf(StorageError);
      await expect(secure.set(name, 'x')).rejects.toBeInstanceOf(StorageError);
      await expect(secure.delete(name)).rejects.toBeInstanceOf(StorageError);
      expect(getItem).not.toHaveBeenCalled();
      expect(setItem).not.toHaveBeenCalled();
      expect(deleteItem).not.toHaveBeenCalled();
    },
  );

  it('rejects a value that is not a string', async () => {
    await expect(secure.set('token', 42 as unknown as string)).rejects.toBeInstanceOf(StorageError);
    await expect(secure.set('token', null as unknown as string)).rejects.toBeInstanceOf(StorageError);
    expect(setItem).not.toHaveBeenCalled();
  });

  describe('errors', () => {
    function everyTextOf(error: unknown): string {
      const e = error as Error;
      return [String(e), e.message, e.stack ?? '', JSON.stringify(e), JSON.stringify(Object.getOwnPropertyNames(e))].join('\n');
    }

    it('never carries the value of a failed write, even when the native error repeats it', async () => {
      setItem.mockRejectedValueOnce(Object.assign(new Error(`Could not store ${SECRET_VALUE}`), { code: 'ERR_SECURESTORE' }));

      const failure = await secure.set('token', SECRET_VALUE).catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(StorageError);
      expect(everyTextOf(failure)).not.toContain(SECRET_VALUE);
      expect((failure as StorageError).cause).toBeUndefined();
      expect(failure).toMatchObject({ area: 'secure', operation: 'write', slot: 'token', nativeCode: 'ERR_SECURESTORE' });
    });

    it('never carries a value a failed read had in it', async () => {
      getItem.mockRejectedValueOnce(new Error(`bad data ${SECRET_VALUE}`));

      const failure = await secure.get('token').catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(StorageError);
      expect(everyTextOf(failure)).not.toContain(SECRET_VALUE);
      expect(failure).toMatchObject({ operation: 'read' });
    });

    it('reports a failed delete as a storage error', async () => {
      deleteItem.mockRejectedValueOnce(new Error(`x ${SECRET_VALUE}`));

      const failure = await secure.delete('token').catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(StorageError);
      expect(everyTextOf(failure)).not.toContain(SECRET_VALUE);
      expect(failure).toMatchObject({ operation: 'delete' });
    });

    it('only shows the first part of a name, so a staff id in a name stays out of the error', async () => {
      setItem.mockRejectedValueOnce(new Error('nope'));

      const failure = await secure.set('deviceSecret.TEST0001', SECRET_VALUE).catch((e: unknown) => e);

      expect(everyTextOf(failure)).not.toContain('TEST0001');
      expect(failure).toMatchObject({ slot: 'deviceSecret' });
    });

    it('drops a native error code that does not look like a plain identifier', async () => {
      setItem.mockRejectedValueOnce(Object.assign(new Error('x'), { code: `leak ${SECRET_VALUE}` }));

      const failure = (await secure.set('token', 'v').catch((e: unknown) => e)) as StorageError;

      expect(failure.nativeCode).toBeUndefined();
      expect(everyTextOf(failure)).not.toContain(SECRET_VALUE);
    });
  });

  it('writes nothing to the console, success or failure', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => jest.spyOn(console, level).mockImplementation(() => {}));
    setItem.mockRejectedValueOnce(new Error(SECRET_VALUE));

    await secure.set('token', SECRET_VALUE).catch(() => undefined);
    await secure.set('token', SECRET_VALUE);
    await secure.get('token');
    await secure.delete('token');

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
