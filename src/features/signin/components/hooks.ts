/** Small hooks the sign-in screens share. */
import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

import { clearSignOutReason, useSession, type SignOutReason } from '@/lib/auth';

/**
 * A ref that is true while the screen is mounted, so that a call that finishes after the person has left does not
 * set state on a screen that is gone.
 */
export function useMountedRef() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/**
 * Swallows the Android back button while the screen is on show. The forced screens use it: a new password or PIN
 * is not optional, and the only way out is "Sign out". (iOS has no back button there: the screens turn the swipe
 * off and have no bar button.)
 */
export function useBlockBack(): void {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);
}

/** What the sign-in screen says about why the last session ended. No entry: the person ended it and knows. */
const SIGN_OUT_SENTENCES: Partial<Record<SignOutReason, string>> = {
  idle: 'You were signed out because this phone was not used for a while.',
  token_idle: 'You were signed out because the app was not used for a long time.',
  password_changed: 'Your password was changed, so you were signed out. Sign in with the new one.',
  account_inactive: 'Your account is not active. Please contact HR.',
  unauthenticated: 'Please sign in again.',
};

/**
 * The sentence for the reason the last session ended, if there is one worth saying. `dismiss()` takes it off the
 * screen, and leaving the screen clears the reason in the session, so it is shown once.
 */
export function useSignOutNotice(): { text: string | null; dismiss: () => void } {
  const { signOutReason } = useSession();
  const text = signOutReason ? (SIGN_OUT_SENTENCES[signOutReason] ?? null) : null;

  // Remember that there was a reason to show, so that leaving the screen clears it in the session (shown once).
  const seen = useRef(false);
  useEffect(() => {
    if (signOutReason) seen.current = true;
  }, [signOutReason]);
  useEffect(
    () => () => {
      if (seen.current) clearSignOutReason();
    },
    [],
  );

  return { text, dismiss: () => clearSignOutReason() };
}
