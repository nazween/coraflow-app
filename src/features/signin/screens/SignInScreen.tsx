import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type TextInput } from 'react-native';
import { useRouter } from 'expo-router';

import { isApiError } from '@/lib/api';
import { getPinProfile, signInWithPassword, signInWithPin, useIsSharedDevice, type PinProfile } from '@/lib/auth';
import { Text } from '@/ui/primitives/Text';
import { typeSpecs } from '@/ui/theme';

import { METRICS, WEB } from '../brand';
import { AuthScreen } from '../components/AuthScreen';
import { CardNotice, type NoticeTone } from '../components/CardNotice';
import { EmployeeIdField } from '../components/EmployeeIdField';
import { describeError, wrongPinSentence } from '../components/errors';
import { GradientButton } from '../components/GradientButton';
import { clearHandover, SIGNIN_REASON_SENTENCES, signinNotice, type SigninReason } from '../components/handover';
import { useMountedRef, useSignOutNotice } from '../components/hooks';
import { FieldError, FieldLabel, IconField } from '../components/IconField';
import { ModeSwitch, type SignInMode } from '../components/ModeSwitch';
import { RememberRow } from '../components/RememberRow';
import { DEFAULT_PREFIX, combineEmployeeId, splitStaffId, type EmployeeIdParts } from '../employeeId';
import { recordRememberChoice, rememberedStaffId } from '../remember';
import { PIN_MAX_LENGTH, PIN_MIN_LENGTH, passwordSignInSchema, pinSignInSchema } from '../schemas';
import { useSigninMethodsComponent } from '../slots';

export interface SignInScreenProps {
  /**
   * Why the PIN screen sent the person here (pin_locked or pin_unavailable). The form shows the sentence the PIN
   * screen kept in memory for that code, or a fixed one; it never shows text taken from a URL.
   */
  reason?: SigninReason | null;
  /** A staff ID to start with (the person the PIN screen was showing). */
  staffId?: string | null;
}

interface FieldErrors {
  employeeId?: string;
  password?: string;
  pin?: string;
}

interface Notice {
  tone: NoticeTone;
  text: string;
}

/** The only characters a PIN has, cut to the longest the server takes. */
function cleanPin(text: string): string {
  return text.replace(/\D/g, '').slice(0, PIN_MAX_LENGTH);
}

/**
 * The sign-in of the website, in the app (parity AUTH-01 and AUTH-02): a white card on the brand gradient with the
 * Employee ID (a prefix chip and a number), a Password or PIN switch, "Remember me on this device", the main button and,
 * under it, whatever the shell registered in the sign-in methods slot (passkey, Google, Apple). The look is the page of
 * resources/views/auth/login.blade.php; the behaviour is the app's, unchanged: the same two sign-in calls, the same
 * error mapping, and nothing here navigates after a sign-in (the session changes and the shell moves on).
 *
 *  - The ID that is sent is the prefix and number joined, as the website builds it (`CCM` + `9001`, or the letters alone
 *    under Other ID). See ../employeeId.ts.
 *  - The switch is on the page on every personal phone. The PIN tab works when this phone holds the PIN of the person who
 *    signed in last; a phone without one says so there. A locked PIN shows "PIN locked" instead. The separate PIN screen
 *    stays for the quick unlock of a returning person.
 *  - What "Remember me" keeps is written in ../remember.ts. It is written only after a sign-in has worked.
 *  - Server messages for a field show under that field; a lockout, a lost connection or anything else shows in a banner at
 *    the top of the card. Whatever goes wrong, what was typed stays.
 */
export function SignInScreen({ reason, staffId }: SignInScreenProps) {
  const router = useRouter();
  const mounted = useMountedRef();
  const Methods = useSigninMethodsComponent();
  const signOutNotice = useSignOutNotice();
  const shared = useIsSharedDevice();
  const idRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const pinRef = useRef<TextInput>(null);
  const busyRef = useRef(false);

  const [id, setId] = useState<EmployeeIdParts>(() =>
    typeof staffId === 'string' && staffId.trim() !== '' ? splitStaffId(staffId) : { prefix: DEFAULT_PREFIX, value: '' },
  );
  const idTouched = useRef(typeof staffId === 'string' && staffId.trim() !== '');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [mode, setMode] = useState<SignInMode>('password');
  // Ticked by default, as on the website's page.
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [pinLocked, setPinLocked] = useState(reason === 'pin_locked');
  // undefined while the phone is being asked; null when it holds no PIN for anyone.
  const [profile, setProfile] = useState<PinProfile | null | undefined>(undefined);
  // Read once: the stored server sentence is forgotten as soon as the form is on show.
  const [notice, setNotice] = useState<Notice | null>(() => {
    const text = signinNotice(reason);
    return text ? { tone: reason === 'pin_locked' ? 'warn' : 'note', text } : null;
  });
  useEffect(() => {
    clearHandover();
  }, []);

  // Who the phone holds a PIN for (the PIN tab), and who signed in last (the number to start with).
  useEffect(() => {
    let alive = true;
    getPinProfile().then(
      (found) => {
        if (alive) setProfile(found);
      },
      () => {
        if (alive) setProfile(null);
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (idTouched.current) return undefined;
    let alive = true;
    void rememberedStaffId().then((saved) => {
      if (alive && saved && !idTouched.current) setId(splitStaffId(saved));
    });
    return () => {
      alive = false;
    };
  }, []);

  // Choosing the other tab puts the cursor in its field, as the website does.
  const modeSeen = useRef(false);
  useEffect(() => {
    if (!modeSeen.current) {
      modeSeen.current = true;
      return;
    }
    (mode === 'pin' ? pinRef : passwordRef).current?.focus();
  }, [mode]);

  const onEdit = () => {
    setBanner(null);
    setErrors({});
  };

  const changeMode = (next: SignInMode) => {
    onEdit();
    setMode(next);
  };

  const submit = async () => {
    const employeeId = combineEmployeeId(id.prefix, id.value);
    const checked = mode === 'pin' ? pinSignInSchema.safeParse({ employeeId, pin }) : passwordSignInSchema.safeParse({ employeeId, password });
    if (!checked.success) {
      // The first message for each field, in the order of the form.
      const problems: FieldErrors = {};
      for (const issue of checked.error.issues) {
        const field = issue.path[0];
        if (field === 'employeeId' || field === 'password' || field === 'pin') problems[field] ??= issue.message;
      }
      setBanner(null);
      setErrors(problems);
      return;
    }

    setBanner(null);
    setErrors({});
    setBusy(true);
    signOutNotice.dismiss();
    try {
      if (mode === 'pin') await signInWithPin({ staffId: employeeId, pin });
      else await signInWithPassword({ staffId: employeeId, password });
      // After the sign-in has worked, never before: a failed try must not change what the phone keeps.
      if (!shared) await recordRememberChoice(remember);
    } catch (error) {
      if (!mounted.current) return;
      if (mode === 'pin' && isApiError(error)) {
        if (error.reason === 'pin_locked' || error.reason === 'pin_unavailable') {
          // The password is the way in: the tab goes back to it with the reason, as the website's page opens after a lock.
          const locked = error.reason === 'pin_locked';
          setPinLocked(locked);
          setNotice({ tone: locked ? 'warn' : 'note', text: error.message.trim() || SIGNIN_REASON_SENTENCES[error.reason] });
          setPin('');
          setMode('password');
          return;
        }
        if (error.status === 422 && error.fields.pin) {
          setErrors({ pin: wrongPinSentence(error) });
          setPin('');
          return;
        }
      }
      const view = describeError(error, mode === 'pin' ? { user_id: 'employeeId', pin: 'pin' } : { user_id: 'employeeId', password: 'password' });
      setErrors(view.fields);
      setBanner(view.banner);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  /** Every way to send (button and Return key) goes through here, so a second press while busy sends nothing. */
  const send = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await submit();
    } finally {
      busyRef.current = false;
    }
  };

  const canGoBack = router.canGoBack();
  const topNotice: Notice | null = notice ?? (signOutNotice.text ? { tone: 'note', text: signOutNotice.text } : null);
  // The switch is the website's: it is on the page whenever a PIN can exist, which is on every personal phone (a shared
  // phone has none). A phone that holds no PIN yet says so under the PIN tab, instead of a field that cannot work.
  const showSwitch = !shared;
  const pinMode = mode === 'pin' && !pinLocked && !shared;
  const pinMissing = pinMode && profile === null;

  return (
    <AuthScreen
      testID="signin-screen"
      title="Welcome back"
      subtitle="Sign in to your staff account"
      leading={canGoBack ? { icon: 'chev-l', label: 'Back to PIN', onPress: () => router.back() } : undefined}
    >
      <View style={styles.form}>
        <CardNotice testID="signin-notice" tone={topNotice?.tone ?? 'note'} text={topNotice?.text} />
        <CardNotice testID="signin-banner" tone="error" text={banner} />

        <EmployeeIdField
          ref={idRef}
          testID="signin-employee-id"
          prefix={id.prefix}
          value={id.value}
          error={errors.employeeId}
          onChange={(next) => {
            idTouched.current = true;
            onEdit();
            setId(next);
          }}
          onSubmitEditing={() => (pinMode ? pinRef : passwordRef).current?.focus()}
        />

        {showSwitch ? <ModeSwitch testID="signin-mode" mode={pinMode ? 'pin' : 'password'} pinLocked={pinLocked} onChange={changeMode} /> : null}

        {pinMissing ? (
          <View style={styles.missing}>
            <CardNotice
              testID="signin-pin-missing"
              tone="note"
              text="No PIN is set up on this phone yet. Sign in with your password once, then you can use a PIN here."
            />
            <LinkText label="Use my password" onPress={() => changeMode('password')} testID="signin-use-password" />
          </View>
        ) : pinMode ? (
          <View>
            <View style={styles.labelRow}>
              <FieldLabel>PIN</FieldLabel>
              <LinkText label="Forgot PIN?" onPress={() => changeMode('password')} testID="signin-forgot-pin" />
            </View>
            <IconField
              ref={pinRef}
              testID="signin-pin"
              icon="shield"
              value={pin}
              onChange={(text) => {
                onEdit();
                setPin(cleanPin(text));
              }}
              secure
              reveal={false}
              invalid={Boolean(errors.pin)}
              placeholder="At least 6 digits"
              accessibilityLabel="PIN"
              keyboardType="number-pad"
              maxLength={PIN_MAX_LENGTH}
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              returnKeyType="go"
              onSubmitEditing={() => void send()}
            />
            <FieldError text={errors.pin} testID="signin-pin-error" />
          </View>
        ) : (
          <View>
            <View style={styles.labelRow}>
              <FieldLabel>Password</FieldLabel>
              <LinkText label="Forgot password?" onPress={() => router.push('/(auth)/forgot')} testID="signin-forgot-password" />
            </View>
            <IconField
              ref={passwordRef}
              testID="signin-password"
              icon="lock"
              value={password}
              onChange={(text) => {
                onEdit();
                setPassword(text);
              }}
              secure
              invalid={Boolean(errors.password)}
              placeholder="Enter your password"
              accessibilityLabel="Password"
              autoComplete="current-password"
              textContentType="password"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={() => void send()}
            />
            <FieldError text={errors.password} testID="signin-password-error" />
          </View>
        )}

        {shared ? null : <RememberRow testID="signin-remember" value={remember} onChange={setRemember} />}

        <GradientButton
          testID="signin-submit"
          icon="door-in"
          label={pinMode ? 'Sign in with PIN' : 'Sign in with password'}
          loading={busy}
          loadingLabel="Signing in…"
          disabled={pinMode && (pinMissing || pin.length < PIN_MIN_LENGTH)}
          onPress={() => void send()}
        />

        {/* The shell registers the component once at start-up; replacing it remounts it, which is what is wanted. */}
        {/* eslint-disable-next-line react-hooks/static-components */}
        {Methods ? <Methods onSignedIn={() => void recordRememberChoice(remember)} /> : null}
      </View>
    </AuthScreen>
  );
}

/**
 * The vertical hit slop that lifts one line of caption text (17 pt) to a 44 pt target: 14 above and 14 below, 45 pt in all.
 * At a larger text size the line grows, so the target only gets bigger.
 */
const LINK_SLOP_Y = Math.ceil((METRICS.hit - typeSpecs.caption.lineHeight) / 2);

/** "Forgot password?" (`.si-link`): small underlined text in a deep orange, with a hit area of at least 44 pt. */
function LinkText({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: LINK_SLOP_Y, bottom: LINK_SLOP_Y, left: 8, right: 8 }}
      onPress={onPress}
    >
      <Text role="caption" style={styles.link}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 },
  link: { color: WEB.link, textDecorationLine: 'underline' },
  missing: { gap: 6, alignItems: 'flex-start' },
});
