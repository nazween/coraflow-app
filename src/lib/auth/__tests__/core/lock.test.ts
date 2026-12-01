import * as LocalAuthentication from 'expo-local-authentication';

import { stored } from '@/lib/storage';

import {
  LOCK_AFTER_MS,
  UNLOCK_FAILURES_BEFORE_FALLBACK,
  isBiometricEnabled,
  resetUnlockFailures,
  setBiometricEnabled,
  shouldLock,
  unlockWithBiometrics,
} from '../../lock';
import { resetSharedForTests, setSessionShared } from '../../shared';

const authenticate = LocalAuthentication.authenticateAsync as jest.Mock;
const hasHardware = LocalAuthentication.hasHardwareAsync as jest.Mock;
const isEnrolled = LocalAuthentication.isEnrolledAsync as jest.Mock;

beforeEach(() => {
  resetSharedForTests();
  resetUnlockFailures();
  authenticate.mockReset();
  authenticate.mockResolvedValue({ success: true });
  hasHardware.mockReset();
  hasHardware.mockResolvedValue(true);
  isEnrolled.mockReset();
  isEnrolled.mockResolvedValue(true);
});

describe('shouldLock', () => {
  const NOW = 1_800_000_000_000;
  const base = { now: NOW, backgroundedAt: NOW - 10_000, biometricEnabled: true, shared: false };

  const table: [string, Partial<Omit<typeof base, 'backgroundedAt'>> & { backgroundedAt?: number | null }, boolean][] = [
    ['59 seconds away does not lock', { backgroundedAt: NOW - (LOCK_AFTER_MS - 1_000) }, false],
    ['exactly 60 seconds away locks', { backgroundedAt: NOW - LOCK_AFTER_MS }, true],
    ['an hour away locks', { backgroundedAt: NOW - 3_600_000 }, true],
    ['a cold start locks', { backgroundedAt: null }, true],
    ['a cold start does not lock when the lock is off', { backgroundedAt: null, biometricEnabled: false }, false],
    ['a long stay does not lock when the lock is off', { backgroundedAt: NOW - 3_600_000, biometricEnabled: false }, false],
    ['a shared phone never locks, even on a cold start', { backgroundedAt: null, shared: true }, false],
    ['a shared phone never locks after a long stay', { backgroundedAt: NOW - 3_600_000, shared: true }, false],
    ['a clock that went backwards locks', { backgroundedAt: NOW + 5_000 }, true],
  ];

  it.each(table)('%s', (_name, over, expected) => {
    expect(shouldLock({ ...base, ...over })).toBe(expected);
  });
});

describe('unlockWithBiometrics', () => {
  it('asks the phone with a prompt and no passcode fallback, and reports success', async () => {
    const result = await unlockWithBiometrics();

    expect(result).toEqual({ status: 'success', failures: 0, offerFallback: false });
    expect(authenticate).toHaveBeenCalledWith(expect.objectContaining({ disableDeviceFallback: true, promptMessage: expect.any(String) }));
  });

  it('offers the PIN or password path after three failed tries, not before', async () => {
    authenticate.mockResolvedValue({ success: false, error: 'authentication_failed' });

    const first = await unlockWithBiometrics();
    const second = await unlockWithBiometrics();
    const third = await unlockWithBiometrics();

    expect([first, second, third].map((r) => [r.status, r.failures, r.offerFallback])).toEqual([
      ['failed', 1, false],
      ['failed', 2, false],
      ['failed', UNLOCK_FAILURES_BEFORE_FALLBACK, true],
    ]);
  });

  it('a success clears the failed tries', async () => {
    authenticate.mockResolvedValueOnce({ success: false, error: 'authentication_failed' });
    authenticate.mockResolvedValueOnce({ success: false, error: 'authentication_failed' });
    await unlockWithBiometrics();
    await unlockWithBiometrics();

    authenticate.mockResolvedValueOnce({ success: true });
    expect((await unlockWithBiometrics()).failures).toBe(0);

    authenticate.mockResolvedValueOnce({ success: false, error: 'authentication_failed' });
    expect(await unlockWithBiometrics()).toMatchObject({ failures: 1, offerFallback: false });
  });

  it('closing the prompt is not a failed try', async () => {
    authenticate.mockResolvedValue({ success: false, error: 'user_cancel' });

    const result = await unlockWithBiometrics();

    expect(result).toEqual({ status: 'cancelled', failures: 0, offerFallback: false });
  });

  it.each(['not_enrolled', 'lockout', 'not_available', 'user_fallback'])('%s offers the fallback at once', async (error) => {
    authenticate.mockResolvedValue({ success: false, error });

    expect(await unlockWithBiometrics()).toMatchObject({ status: 'unavailable', offerFallback: true });
  });

  it('a phone without enrolled biometrics offers the fallback without showing a prompt', async () => {
    isEnrolled.mockResolvedValue(false);

    expect(await unlockWithBiometrics()).toMatchObject({ status: 'unavailable', offerFallback: true });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('a native module that throws does not trap the person behind the lock', async () => {
    authenticate.mockRejectedValue(new Error('native failure'));

    expect(await unlockWithBiometrics()).toMatchObject({ status: 'unavailable', offerFallback: true });
  });

  it('two calls at the same time share one prompt', async () => {
    let finish: (value: { success: boolean }) => void = () => undefined;
    authenticate.mockReturnValue(new Promise((resolve) => (finish = resolve)));

    const a = unlockWithBiometrics();
    const b = unlockWithBiometrics();
    await Promise.resolve();
    await Promise.resolve();
    finish({ success: true });

    expect(await a).toEqual(await b);
    expect(authenticate).toHaveBeenCalledTimes(1);
  });

  it('resetUnlockFailures starts the next lock screen at zero', async () => {
    authenticate.mockResolvedValue({ success: false, error: 'authentication_failed' });
    await unlockWithBiometrics();
    await unlockWithBiometrics();

    resetUnlockFailures();

    expect((await unlockWithBiometrics()).failures).toBe(1);
  });
});

describe('setBiometricEnabled', () => {
  it('turns the lock on after one successful prompt and keeps it in the secure store', async () => {
    expect(await setBiometricEnabled(true)).toBe(true);

    expect(await stored.biometricEnabled.get()).toBe(true);
    expect(await isBiometricEnabled()).toBe(true);
  });

  it('stays off when the prompt does not succeed', async () => {
    authenticate.mockResolvedValue({ success: false, error: 'authentication_failed' });

    expect(await setBiometricEnabled(true)).toBe(false);
    expect(await stored.biometricEnabled.get()).toBe(false);
  });

  it('stays off when the phone has no biometrics', async () => {
    hasHardware.mockResolvedValue(false);

    expect(await setBiometricEnabled(true)).toBe(false);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('cannot be turned on while the phone is shared', async () => {
    setSessionShared(true);

    expect(await setBiometricEnabled(true)).toBe(false);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('turns off without a prompt', async () => {
    await stored.biometricEnabled.set(true);

    expect(await setBiometricEnabled(false)).toBe(false);
    expect(await isBiometricEnabled()).toBe(false);
    expect(authenticate).not.toHaveBeenCalled();
  });
});
