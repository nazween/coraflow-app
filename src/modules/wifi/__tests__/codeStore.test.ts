/**
 * The last WiFi code kept on the phone (acceptance 8): written to the secure store only on a personal phone, never in shared-device
 * mode, one item for each staff ID, never in AsyncStorage, and removed by the sign-out wipe.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { resetSharedForTests, setSharedMode } from '@/lib/auth/shared';
import { secure, wipeUserData } from '@/lib/storage';

import {
  WIPE_HOOK_NAME,
  clearAllSavedCodes,
  clearSavedCode,
  readSavedCode,
  savedCodeName,
  writeSavedCode,
  type SavedCode,
} from '../codeStore';

const SAVED: SavedCode = { code: 'coralmoon47', parts: ['coral', 'moon', '47'], rotatedAt: '2026-11-20T09:00:00+05:00', savedAt: 1_700_000_000_000 };

afterEach(() => {
  resetSharedForTests();
  jest.restoreAllMocks();
});

describe('the name of the item', () => {
  it('is one item for each staff ID, trimmed and upper-cased, in the secure store namespace', () => {
    expect(savedCodeName('TEST0001')).toBe('wifi.code.TEST0001');
    expect(savedCodeName('  test0001 ')).toBe('wifi.code.TEST0001');
    expect(savedCodeName('sysadmin')).toBe('wifi.code.SYSADMIN');
  });

  it('is null for something that cannot be a staff ID, so nothing is stored under a made-up key', () => {
    expect(savedCodeName(null)).toBeNull();
    expect(savedCodeName(undefined)).toBeNull();
    expect(savedCodeName('')).toBeNull();
    expect(savedCodeName('TEST 0001')).toBeNull();
    expect(savedCodeName('../TEST0001')).toBeNull();
    expect(savedCodeName('A'.repeat(65))).toBeNull();
  });
});

describe('on a personal phone', () => {
  it('keeps the code in the secure store and reads it back for the same person only', async () => {
    expect(await writeSavedCode('TEST0001', SAVED)).toBe(true);

    expect(await readSavedCode('TEST0001')).toEqual(SAVED);
    expect(await readSavedCode('test0001')).toEqual(SAVED);
    expect(await readSavedCode('TEST0002')).toBeNull();
    expect(await readSavedCode(null)).toBeNull();
    expect(await secure.get('wifi.code.TEST0001')).toContain('coralmoon47');
  });

  it('keeps a separate item for each person who used the phone', async () => {
    await writeSavedCode('TEST0001', SAVED);
    await writeSavedCode('TEST0002', { ...SAVED, code: 'reefshell61', parts: ['reef', 'shell', '61'] });

    expect((await readSavedCode('TEST0001'))?.code).toBe('coralmoon47');
    expect((await readSavedCode('TEST0002'))?.code).toBe('reefshell61');
  });

  it('never puts the code in AsyncStorage, where the query cache and other small values live', async () => {
    await writeSavedCode('TEST0001', SAVED);

    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);

    expect(JSON.stringify(values)).not.toContain('coralmoon47');
    expect(keys.some((key) => key.toLowerCase().includes('wifi'))).toBe(false);
  });

  it('forgets one person when asked, and leaves the other', async () => {
    await writeSavedCode('TEST0001', SAVED);
    await writeSavedCode('TEST0002', SAVED);

    await clearSavedCode('TEST0001');

    expect(await readSavedCode('TEST0001')).toBeNull();
    expect(await readSavedCode('TEST0002')).not.toBeNull();
  });

  it('treats an item that is not the shape this app writes as no code', async () => {
    await secure.set('wifi.code.TEST0001', JSON.stringify({ v: 2, code: 'x' }));
    expect(await readSavedCode('TEST0001')).toBeNull();

    await secure.set('wifi.code.TEST0001', 'not json');
    expect(await readSavedCode('TEST0001')).toBeNull();
  });

  it('answers false, without throwing, when the secure store fails, and says nothing about the code', async () => {
    jest.spyOn(secure, 'set').mockRejectedValue(new Error('keychain locked'));

    await expect(writeSavedCode('TEST0001', SAVED)).resolves.toBe(false);
  });
});

describe('in shared-device mode (the gate phone)', () => {
  it('writes nothing, reads nothing and removes what it finds', async () => {
    await writeSavedCode('TEST0001', SAVED);
    expect(await readSavedCode('TEST0001')).not.toBeNull();

    await setSharedMode(true);

    expect(await readSavedCode('TEST0001')).toBeNull();
    expect(await writeSavedCode('TEST0001', { ...SAVED, code: 'reefshell61', parts: ['reef', 'shell', '61'] })).toBe(false);
    expect(await secure.get('wifi.code.TEST0001')).toBeNull();
  });

  it('does not create an item for a person who never had one', async () => {
    await setSharedMode(true);

    expect(await writeSavedCode('TEST0003', SAVED)).toBe(false);
    expect(await secure.get('wifi.code.TEST0003')).toBeNull();
    expect(await secure.get('wifi.codes')).toBeNull();
  });
});

describe('the sign-out wipe', () => {
  it('registers a wipe hook at load, and the hook removes every code kept on the phone', async () => {
    expect(WIPE_HOOK_NAME).toBe('wifi.code');
    await writeSavedCode('TEST0001', SAVED);
    await writeSavedCode('TEST0002', SAVED);

    await wipeUserData({ keepDeviceSecrets: true });

    expect(await secure.get('wifi.code.TEST0001')).toBeNull();
    expect(await secure.get('wifi.code.TEST0002')).toBeNull();
    expect(await secure.get('wifi.codes')).toBeNull();
  });

  it('also runs on End shift, which drops the device secrets too', async () => {
    await writeSavedCode('TEST0001', SAVED);

    await wipeUserData({ keepDeviceSecrets: false });

    expect(await secure.get('wifi.code.TEST0001')).toBeNull();
  });

  it('is safe to run when nothing was kept, and twice', async () => {
    await expect(clearAllSavedCodes()).resolves.toBeUndefined();
    await expect(wipeUserData()).resolves.toBeUndefined();
  });

  it('still removes the other codes when one cannot be removed', async () => {
    await writeSavedCode('TEST0001', SAVED);
    await writeSavedCode('TEST0002', SAVED);
    const original = secure.delete.bind(secure);
    jest.spyOn(secure, 'delete').mockImplementation(async (name: string) => {
      if (name === 'wifi.code.TEST0001') throw new Error('locked');
      return original(name);
    });

    await clearAllSavedCodes();

    expect(await secure.get('wifi.code.TEST0002')).toBeNull();
  });
});
