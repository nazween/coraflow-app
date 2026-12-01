import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { isApiError } from '@/lib/api';
import {
  getPinProfile,
  isBiometricAvailable,
  isBiometricEnabled,
  signInWithPin,
  unlockWithBiometrics,
  useIsSharedDevice,
  type PinProfile,
} from '@/lib/auth';
import { LinkButton } from '@/ui/controls/LinkButton';
import { PIN_LENGTH, PinDots } from '@/ui/controls/PinDots';
import { PinPad } from '@/ui/controls/PinPad';
import type { CodeStatus } from '@/ui/controls/feedback';
import { Avatar } from '@/ui/display/Avatar';

import { AuthScreen } from '../components/AuthScreen';
import { BrandBackdrop } from '../components/BrandBackdrop';
import { describeError, lockoutSentence, wrongPinSentence } from '../components/errors';
import { FormNotice } from '../components/FormNotice';
import { handOverToPassword, type SigninReason } from '../components/handover';
import { useMountedRef } from '../components/hooks';
import { PIN_MAX_LENGTH, PIN_MIN_LENGTH } from '../schemas';

/** How long the red, shaking dots stay on show after a wrong PIN before they empty (the shake itself is 360 ms). */
export const PIN_ERROR_HOLD_MS = 650;

/**
 * A PIN has 6 to 8 digits (the web lets people choose any of them), and a wrong try counts toward the lock after
 * five, so the pad must not send the first six digits of a longer PIN. With 6 or 7 digits it waits this long for
 * another digit before it sends; the eighth digit sends at once.
 */
export const PIN_SUBMIT_DELAY_MS = 800;

/**
 * After a delete that leaves 6 or 7 digits the pad waits much longer before it sends. Someone with a longer PIN
 * who is fixing a typo has time to type the next digit, and someone who deleted a stray extra digit from a
 * 6-digit PIN is not left with a PIN that never goes.
 */
export const PIN_SUBMIT_AFTER_DELETE_MS = 2500;

interface Message {
  text: string;
  tone: 'error' | 'info';
}

/**
 * The PIN sign-in for a returning person (parity AUTH-02): their avatar, "Welcome back", six dots and the keypad.
 *
 * It is only for a phone that holds the device secret of the last person who signed in, and that is not shared.
 * Without that, or when the PIN is locked or not set up (the server's pin_locked and pin_unavailable answers), it
 * hands over to the password form with the reason. The PIN is sent when it is complete: after a short pause once
 * it has 6 or 7 digits (a longer PIN is not cut short), after a longer one when a delete leaves 6 or 7, at once at
 * 8. Leaving for the password form or the Face ID prompt drops a half-typed PIN, so it is never sent unseen. A wrong PIN shakes the dots and
 * says how many tries are left. The Face ID key shows only when the person turned the biometric lock
 * on; it confirms the owner but cannot sign in by itself, because the server accepts only a PIN.
 *
 * Nothing here navigates after a good PIN: the session changes and the shell moves on.
 */
export function PinScreen() {
  const router = useRouter();
  const mounted = useMountedRef();
  const shared = useIsSharedDevice();
  const [profile, setProfile] = useState<PinProfile | null | undefined>(undefined);
  const [biometric, setBiometric] = useState(false);
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState<CodeStatus>('idle');
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const pinRef = useRef('');
  const busyRef = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sendTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Who to show, and whether the Face ID key belongs on the pad.
  useEffect(() => {
    let alive = true;
    void getPinProfile().then((found) => {
      if (alive) setProfile(found);
    });
    void Promise.all([isBiometricEnabled(), isBiometricAvailable()]).then(([enabled, available]) => {
      if (alive) setBiometric(enabled && available);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(
    () => () => {
      clearTimeout(holdTimer.current);
      clearTimeout(sendTimer.current);
    },
    [],
  );

  // No secret for the last person, or a shared phone: there is no PIN to enter here.
  const offered = profile !== undefined && profile !== null && !shared;
  const unavailable = profile === null || shared;
  useEffect(() => {
    if (unavailable) router.replace('/(auth)/sign-in');
  }, [unavailable, router]);

  const setBusyBoth = (value: boolean) => {
    busyRef.current = value;
    if (mounted.current) setBusy(value);
  };

  /** Forgets a half-typed PIN and stops a send that is waiting, so nothing goes from a screen that is not on show. */
  const dropPin = () => {
    clearTimeout(sendTimer.current);
    pinRef.current = '';
    setPin('');
  };

  /**
   * Opens the password form. A reason goes in the URL only as a code; the server's sentence for it stays in
   * memory (see components/handover), because text in a URL could come from anyone's link.
   */
  const toPassword = (reason: SigninReason | null, serverText: string | null, replace: boolean) => {
    dropPin();
    if (reason) handOverToPassword(reason, serverText);
    const params = { ...(reason ? { reason } : {}), ...(profile ? { staffId: profile.staffId } : {}) };
    const target = { pathname: '/(auth)/sign-in', params } as const;
    if (replace) router.replace(target);
    else router.push(target);
  };

  const submit = async (code: string) => {
    if (!profile) return;
    setBusyBoth(true);
    try {
      await signInWithPin({ staffId: profile.staffId, pin: code });
      if (mounted.current) setStatus('ok');
    } catch (error) {
      if (!mounted.current) return;
      if (isApiError(error) && (error.reason === 'pin_locked' || error.reason === 'pin_unavailable')) {
        setBusyBoth(false);
        toPassword(error.reason, error.message || null, true);
        return;
      }
      if (isApiError(error) && error.status === 422 && error.fields.pin) {
        // Wrong PIN: the dots shake and stay red for a moment, then empty for the next try.
        setStatus('error');
        setMessage({ text: wrongPinSentence(error), tone: 'error' });
        holdTimer.current = setTimeout(() => {
          pinRef.current = '';
          if (!mounted.current) return;
          setPin('');
          setStatus('idle');
          setBusyBoth(false);
        }, PIN_ERROR_HOLD_MS);
        return;
      }
      // Lockout, no connection or anything else: say so and let the person start the PIN again.
      const text = isApiError(error) && error.status === 429 ? lockoutSentence(error) : (describeError(error).banner ?? '');
      pinRef.current = '';
      setPin('');
      setStatus('idle');
      setMessage(text ? { text, tone: 'error' } : null);
      setBusyBoth(false);
      return;
    }
    setBusyBoth(false);
  };

  /** Sends a complete PIN: at once with the most digits, after a pause for another digit with fewer. */
  const scheduleSend = (pause: number) => {
    clearTimeout(sendTimer.current);
    const length = pinRef.current.length;
    if (length >= PIN_MAX_LENGTH) {
      void submit(pinRef.current);
    } else if (length >= PIN_MIN_LENGTH) {
      sendTimer.current = setTimeout(() => void submit(pinRef.current), pause);
    }
  };

  const onDigit = (digit: string) => {
    if (busyRef.current || status === 'ok' || pinRef.current.length >= PIN_MAX_LENGTH) return;
    pinRef.current += digit;
    setPin(pinRef.current);
    setMessage(null);
    if (status !== 'idle') setStatus('idle');
    scheduleSend(PIN_SUBMIT_DELAY_MS);
  };

  const onDelete = () => {
    if (busyRef.current || status === 'ok' || pinRef.current === '') return;
    pinRef.current = pinRef.current.slice(0, -1);
    setPin(pinRef.current);
    setMessage(null);
    // A delete is a correction under way: wait much longer before sending what is left.
    scheduleSend(PIN_SUBMIT_AFTER_DELETE_MS);
  };

  const onBiometric = async () => {
    if (busyRef.current) return;
    // The prompt covers the pad: a PIN typed before it must not be sent behind it.
    dropPin();
    const result = await unlockWithBiometrics('Confirm it is you');
    if (!mounted.current || result.status === 'cancelled') return;
    const text =
      result.status === 'success'
        ? 'Thanks. Now enter your PIN to sign in.'
        : result.status === 'failed'
          ? 'Face ID did not match. Enter your PIN.'
          : "Face ID isn't available right now. Enter your PIN.";
    setMessage({ text, tone: 'info' });
  };

  if (!offered || !profile) {
    // Nothing to show until the phone has said who this is (or has sent the person to the password form), but the page
    // stays the brand gradient: the (auth) layout draws none behind the stack, so a clear view here would flash flat coral.
    return (
      <View testID="pin-screen" style={styles.empty}>
        <BrandBackdrop />
      </View>
    );
  }

  const firstName = profile.name?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Welcome back, ${firstName}` : 'Welcome back';

  return (
    <AuthScreen
      testID="pin-screen"
      title={greeting}
      subtitle="Enter your PIN"
      centered
      snug
      above={
        <View style={styles.avatar}>
          <Avatar name={profile.name ?? undefined} size={76} ring />
        </View>
      }
    >
      <View style={styles.pad}>
        <PinDots filled={pin.length} length={Math.max(PIN_LENGTH, pin.length)} status={status} style={styles.dots} />

        <View style={styles.message}>
          <FormNotice testID="pin-message" text={message?.text} tone={message?.tone} centered />
        </View>

        <FitWidth natural={PIN_PAD_WIDTH}>
          <PinPad
            onDigit={onDigit}
            onDelete={onDelete}
            onBiometric={biometric ? () => void onBiometric() : undefined}
            biometricLabel="Use Face ID or fingerprint"
            busy={busy}
          />
        </FitWidth>

        <LinkButton
          label="Use password instead"
          onPress={() => toPassword(null, null, false)}
          style={styles.switch}
          testID="pin-use-password"
        />
      </View>
    </AuthScreen>
  );
}

/** The keypad is 294 pt wide (three 78 pt keys, 30 pt apart). */
const PIN_PAD_WIDTH = 294;

/**
 * Shrinks what is `natural` points wide to the room the card gives it, on a phone narrower than the pad plus the card's
 * padding (a 320 pt Android phone). It never grows it. The pad keeps its height, so the screen only gains a little space.
 */
function FitWidth({ natural, children }: { natural: number; children: React.ReactNode }) {
  const [room, setRoom] = useState(natural);
  const scale = Math.min(1, room / natural);
  return (
    <View onLayout={(event) => setRoom(event.nativeEvent.layout.width)} style={styles.fit}>
      <View style={{ width: natural, transform: [{ scale }] }}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1 },
  avatar: { alignItems: 'center', marginBottom: 16 },
  pad: { alignItems: 'center' },
  fit: { alignSelf: 'stretch', alignItems: 'center' },
  dots: { marginTop: 4 },
  message: { minHeight: 44, justifyContent: 'center', alignSelf: 'stretch', paddingHorizontal: 8, marginTop: 6 },
  switch: { marginTop: 16 },
});
