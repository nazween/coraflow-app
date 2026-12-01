/**
 * The biometric lock (parity row AUTH-17). On a personal phone whose owner turned it on, the app locks after
 * 60 seconds in the background and on every cold start. Unlocking asks the phone for Face ID or a fingerprint.
 * After three failed tries the screen offers the PIN or password path. The lock never applies to a shared
 * phone or a shared account.
 *
 * The pure rule (shouldLock) and the prompt (unlockWithBiometrics) live here. Moving the app to "locked" and
 * back is session.ts; the screen is F-APP-18.
 */
import * as LocalAuthentication from 'expo-local-authentication';

import { stored } from '@/lib/storage';

import { isSharedDevice } from './shared';

/** The app locks when it was in the background for at least this long. */
export const LOCK_AFTER_MS = 60_000;

/** Failed Face ID or fingerprint tries after which the screen offers the PIN or password path. */
export const UNLOCK_FAILURES_BEFORE_FALLBACK = 3;

export interface ShouldLockInput {
  now: number;
  /**
   * When the app went to the background (epoch milliseconds). `null` means the app has no such moment because
   * it has just been started: a cold start. Callers must not pass `null` for a return from "inactive" (the
   * app switcher, a system sheet), only for a real launch.
   */
  backgroundedAt: number | null;
  /** The person turned the biometric lock on. */
  biometricEnabled: boolean;
  /** The phone or the session is shared. */
  shared: boolean;
}

/**
 * Should the app show the lock screen now? Never on a shared phone, never when the person did not turn the lock
 * on, always on a cold start, and after a stay in the background of at least LOCK_AFTER_MS. A clock that moved
 * backwards locks too: nobody can tell how long the app was away.
 */
export function shouldLock(input: ShouldLockInput): boolean {
  if (input.shared || !input.biometricEnabled) return false;
  if (input.backgroundedAt === null) return true;
  const away = input.now - input.backgroundedAt;
  return away < 0 || away >= LOCK_AFTER_MS;
}

// ---------------------------------------------------------------------------------------------------------
// The prompt
// ---------------------------------------------------------------------------------------------------------

export type UnlockStatus =
  /** The phone recognised the person. */
  | 'success'
  /** The phone did not recognise the person (a failed try that counts). */
  | 'failed'
  /** The person closed the prompt, or the system did. Not a failed try. */
  | 'cancelled'
  /** Biometrics cannot be used now (not enrolled, no hardware, locked out): offer the fallback at once. */
  | 'unavailable';

export interface UnlockResult {
  status: UnlockStatus;
  /** Failed tries since the last success or reset. */
  failures: number;
  /** True when the screen should offer "Use PIN or password". */
  offerFallback: boolean;
}

// What expo-local-authentication reports in `error`.
const CANCELLED = new Set(['user_cancel', 'system_cancel', 'app_cancel']);
const UNAVAILABLE = new Set(['not_enrolled', 'not_available', 'passcode_not_set', 'lockout', 'user_fallback', 'biometric_unavailable']);

let failures = 0;
let prompt: Promise<UnlockResult> | null = null;

/** Forgets the failed tries. The session calls it when it locks, so every lock screen starts at zero. */
export function resetUnlockFailures(): void {
  failures = 0;
}

async function askPhone(promptMessage: string): Promise<UnlockResult> {
  let status: UnlockStatus;
  try {
    const available = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
    if (!available) {
      status = 'unavailable';
    } else {
      const outcome = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: 'Cancel',
        // The way out is the app's own PIN or password path, not the phone's passcode.
        disableDeviceFallback: true,
      });
      if (outcome.success) {
        status = 'success';
      } else {
        const error = String((outcome as { error?: unknown }).error ?? '');
        status = CANCELLED.has(error) ? 'cancelled' : UNAVAILABLE.has(error) ? 'unavailable' : 'failed';
      }
    }
  } catch {
    // The native module refused (not a person's mistake): do not trap the person behind the lock.
    status = 'unavailable';
  }

  if (status === 'success') failures = 0;
  if (status === 'failed') failures += 1;
  return {
    status,
    failures,
    offerFallback: status === 'unavailable' || failures >= UNLOCK_FAILURES_BEFORE_FALLBACK,
  };
}

/**
 * Shows the Face ID or fingerprint prompt. Two calls at the same time share one prompt. It answers; it does
 * not change the session (session.unlockApp() does that on `success`).
 */
export function unlockWithBiometrics(promptMessage = 'Unlock CoraFlow'): Promise<UnlockResult> {
  if (!prompt) {
    prompt = askPhone(promptMessage).finally(() => {
      prompt = null;
    });
  }
  return prompt;
}

// ---------------------------------------------------------------------------------------------------------
// The setting
// ---------------------------------------------------------------------------------------------------------

/** True when the phone has biometric hardware with a face or finger enrolled. */
export async function isBiometricAvailable(): Promise<boolean> {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

/** True when the person turned the lock on. A store that cannot be read counts as off. */
export async function isBiometricEnabled(): Promise<boolean> {
  try {
    return await stored.biometricEnabled.get();
  } catch {
    return false;
  }
}

/**
 * Turns the lock on or off and answers what it is now. Turning it on needs a shared-free phone, biometrics the
 * phone can use, and one successful prompt (so the person knows what will be asked). The setting belongs to
 * the phone: no sign-out clears it.
 */
export async function setBiometricEnabled(on: boolean): Promise<boolean> {
  if (!on) {
    await stored.biometricEnabled.set(false);
    return false;
  }
  if (isSharedDevice() || !(await isBiometricAvailable())) return isBiometricEnabled();
  const result = await unlockWithBiometrics('Turn on the lock for CoraFlow');
  if (result.status !== 'success') return isBiometricEnabled();
  await stored.biometricEnabled.set(true);
  return true;
}
