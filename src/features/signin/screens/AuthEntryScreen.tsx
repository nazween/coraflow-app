import React, { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';

import { getPinProfile, useIsSharedDevice } from '@/lib/auth';

import { BrandBackdrop } from '../components/BrandBackdrop';
import { forgetPersonUnlessRemembered } from '../remember';

/**
 * The front door of the (auth) group: it sends a returning person to the PIN screen and everyone else to the
 * password form. The PIN screen is offered only when this phone holds the device secret of the last person who
 * signed in and the phone is not shared (getPinProfile answers null otherwise). The shell may also open
 * /(auth)/sign-in or /(auth)/pin directly; the PIN screen sends itself to the password form when it has no one
 * to show.
 *
 * Every sign-out ends here (the shell sends a signed-out app to the index route), so this is where the phone forgets a
 * person who signed in with "Remember me on this device" unticked: it does that first, then asks who to show. See
 * ../remember.ts.
 */
export function AuthEntryScreen() {
  const shared = useIsSharedDevice();
  const [profile, setProfile] = useState<'checking' | 'pin' | 'password'>('checking');

  useEffect(() => {
    let alive = true;
    // Nothing is shown before the forgetting is done, or a person who asked to be forgotten would see their PIN screen.
    void forgetPersonUnlessRemembered()
      .then(() => getPinProfile())
      .then((found) => {
        if (alive) setProfile(found ? 'pin' : 'password');
      });
    return () => {
      alive = false;
    };
  }, []);

  if (shared) return <Redirect href="/(auth)/sign-in" />;
  // The brand gradient while the phone answers, so the page does not flash the app's own background before the sign-in page.
  if (profile === 'checking') return <BrandBackdrop />;
  return <Redirect href={profile === 'pin' ? '/(auth)/pin' : '/(auth)/sign-in'} />;
}
