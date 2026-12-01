/**
 * Which of the optional sign-in methods this phone can run at all. The server switches (settings.signin) say
 * whether a method is wanted; these say whether the phone can do it. Both must be true for a button to show.
 * A check that fails counts as "no": a button that cannot work is worse than none.
 */
import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Passkeys from 'react-native-passkeys';

import { isBiometricAvailable } from '@/lib/auth';

/**
 * True when the phone can sign in with a passkey: iOS 15 or later, Android 9 or later (the library's own test),
 * and on an iPhone also Face ID or Touch ID set up, because the library's native module throws "Biometrics must be
 * enabled" without it. Android's credential manager works with any screen lock.
 */
export async function isPasskeySupported(): Promise<boolean> {
  try {
    if (!Passkeys.isSupported()) return false;
    if (Platform.OS === 'ios') return await isBiometricAvailable();
    return true;
  } catch {
    return false;
  }
}

/** True on an iPhone or iPad where "Sign in with Apple" can run. Never on Android (the browser flow is Google's only). */
export async function isAppleAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}
