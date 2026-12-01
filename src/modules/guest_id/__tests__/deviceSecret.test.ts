import { secure } from '@/lib/storage';

import {
  DEVICE_HEADER,
  clearDeviceSecret,
  deviceHeaders,
  getDeviceSecret,
  secretName,
  setDeviceSecret,
} from '../deviceSecret';

const SECRET = `test-secret-${'0'.repeat(51)}`;

describe('where the secret is kept', () => {
  it('uses the name guestIdDevice.<STAFFID>, upper-cased and trimmed', () => {
    expect(secretName('TEST0001')).toBe('guestIdDevice.TEST0001');
    expect(secretName('  test0001 ')).toBe('guestIdDevice.TEST0001');
    expect(secretName('test.0001_a-b')).toBe('guestIdDevice.TEST.0001_A-B');
  });

  it('refuses a staff ID that cannot be a secure-store name', () => {
    expect(secretName('')).toBeNull();
    expect(secretName(null)).toBeNull();
    expect(secretName(undefined)).toBeNull();
    expect(secretName('TEST 0001')).toBeNull();
    expect(secretName('a'.repeat(65))).toBeNull();
  });

  it('stores, reads and forgets a secret per staff ID, in the secure store', async () => {
    await setDeviceSecret('TEST0001', SECRET);

    expect(await secure.get('guestIdDevice.TEST0001')).toBe(SECRET);
    expect(await getDeviceSecret('test0001')).toBe(SECRET);
    // Another person on the same phone has none.
    expect(await getDeviceSecret('TEST0002')).toBeNull();

    await clearDeviceSecret('TEST0001');
    expect(await getDeviceSecret('TEST0001')).toBeNull();
    // Forgetting a secret that is not there is fine.
    await expect(clearDeviceSecret('TEST0001')).resolves.toBeUndefined();
  });

  it('keeps no secret for a person without a usable staff ID, and does not accept an empty one', async () => {
    await expect(setDeviceSecret('TEST 0001', SECRET)).rejects.toThrow();
    await expect(setDeviceSecret('TEST0001', '')).rejects.toThrow();
    expect(await getDeviceSecret(null)).toBeNull();
  });

  it('puts no secret in the message of its own errors', async () => {
    const failure = await setDeviceSecret('TEST 0001', SECRET).catch((error: Error) => error);
    expect(String((failure as Error).message)).not.toContain(SECRET);
  });
});

describe('the header', () => {
  it('is X-GuestId-Device, for a /guest-id/ path with a secret', () => {
    expect(DEVICE_HEADER).toBe('X-GuestId-Device');
    expect(deviceHeaders('/guest-id/guests', SECRET)).toEqual({ 'X-GuestId-Device': SECRET });
    expect(deviceHeaders('/guest-id/devices/me', SECRET)).toEqual({ 'X-GuestId-Device': SECRET });
  });

  it('is left off every other path, and when there is no secret', () => {
    expect(deviceHeaders('/me', SECRET)).toBeUndefined();
    expect(deviceHeaders('/admin/guest-id/devices', SECRET)).toBeUndefined();
    expect(deviceHeaders('/guest-idx/guests', SECRET)).toBeUndefined();
    expect(deviceHeaders('/guest-id/guests', null)).toBeUndefined();
    expect(deviceHeaders('/guest-id/guests', '')).toBeUndefined();
  });
});
