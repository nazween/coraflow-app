/**
 * The "or" row under the sign-in form: Passkey, Google and Apple as three equal logo-only buttons in one centred row
 * (parity AUTH-03, 04, 05; the Apple look follows Apple's logo-only guidance, Y-APP-04).
 *
 * What shows, and when:
 *  - a method shows only when the server has switched it on (settings.signin.<method> is true) AND this phone can
 *    run it: Apple only on iOS, the passkey only where the system supports passkeys (support.ts);
 *  - a method that does not show leaves no gap: the others keep their size and the row stays centred;
 *  - the three buttons are one component with one size, so they are equal by construction: the same width, height,
 *    corner radius and outline. No word is printed on any of them, so a larger text size cannot make the row wrap;
 *  - the Apple button is a black button with a white logo in the light scheme, and a white button with a black logo
 *    (and a black outline, because the card is white) in the dark scheme. The logo is Apple's own SF Symbol
 *    `apple.logo`. The button runs the same `run('apple')` path as before: the flow itself (apple.ts) is unchanged;
 *  - nothing at all renders on a phone in shared mode (the gate phone: no passkey, Google or Apple there), nor while
 *    no method is available, so the sign-in screen has no stray "or" divider;
 *  - all three methods are off on the server until verified, so by default this renders nothing.
 *
 * The component finishes the sign-in itself: the flows end in the auth core's acceptLogin, the session changes and the
 * shell moves on. It shows one sentence under the buttons when a method fails, and nothing when the person cancels.
 * It sits inside the white sign-in card, so the ink of Passkey and Google is fixed (dark on white) in both colour
 * schemes. It takes no props, because the shell registers it as a slot (setSigninMethodsComponent); `signin` and
 * `onSignedIn` are for a screen or a test that has the switches already or wants to know.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, useColorScheme, type ViewStyle } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Svg, { Path } from 'react-native-svg';

import { useIsSharedDevice, type LoginResult } from '@/lib/auth';
import { Icon } from '@/ui/Icon';
import { Spinner } from '@/ui/primitives/Spinner';
import { Text } from '@/ui/primitives/Text';
import { resolveScheme, useAppearance, type ColorSchemeName } from '@/ui/theme';

import { METRICS, WEB } from '../brand';
import { CardNotice } from '../components/CardNotice';
import { signInWithApple } from './apple';
import { signInWithGoogle } from './google';
import { signInWithPasskey } from './passkey';
import type { SigninOutcome } from './request';
import { useSigninSwitches, type SigninSwitchesInput } from './settings';
import { isAppleAvailable, isPasskeySupported } from './support';

export type SigninMethod = 'passkey' | 'google' | 'apple';

const FLOWS: Record<SigninMethod, () => Promise<SigninOutcome>> = {
  passkey: signInWithPasskey,
  google: signInWithGoogle,
  apple: signInWithApple,
};

export interface SigninMethodsProps {
  /** The `signin` block of the settings, if the screen has it. Without it the component reads the server's switches. */
  signin?: SigninSwitchesInput | null;
  /** Called once a method has signed the person in (the session has already changed). */
  onSignedIn?: (result: LoginResult) => void;
}

/** Whether this phone can run the methods the server switched on. Unknown counts as "no". */
function usePhoneSupport(wantPasskey: boolean, wantApple: boolean): { passkey: boolean; apple: boolean } {
  const [support, setSupport] = useState({ passkey: false, apple: false });

  useEffect(() => {
    if (!wantPasskey) return undefined;
    let current = true;
    void isPasskeySupported().then((ok) => {
      if (current) setSupport((now) => (now.passkey === ok ? now : { ...now, passkey: ok }));
    });
    return () => {
      current = false;
    };
  }, [wantPasskey]);

  useEffect(() => {
    if (!wantApple) return undefined;
    let current = true;
    void isAppleAvailable().then((ok) => {
      if (current) setSupport((now) => (now.apple === ok ? now : { ...now, apple: ok }));
    });
    return () => {
      current = false;
    };
  }, [wantApple]);

  return support;
}

/**
 * The colour scheme the person is using, read the way the theme provider reads it (their Appearance choice, else the
 * phone). It is not `useColorSchemeName()`: inside the sign-in card that hook always says "light", because the card
 * holds a light theme of its own, and the Apple button has to follow the phone's real scheme.
 */
function useAppScheme(): ColorSchemeName {
  const system = useColorScheme();
  const appearance = useAppearance();
  return resolveScheme(appearance, system);
}

/** Every button is this wide and this high: square, as Apple's logo-only button always is (1:1). Well above the 44 pt minimum target. */
export const METHOD_BUTTON_SIZE = 56;

/** The space between two buttons: more than a tenth of a button's height, which is Apple's minimum margin around its button. */
export const METHOD_GAP = 14;

/** The corner radius of the three buttons: the same as a field. */
const RADIUS = METRICS.fieldRadius;

/** Passkey's and Google's picture: 24 pt, centred in the button. */
const GLYPH_SIZE = 24;

/**
 * How big Apple's logo is in its button, as a share of the button's height. Apple's logo-only artwork is square and
 * keeps the logo a little under half the height, the rest being its own built-in padding; nothing is added or cropped
 * here, and the logo is centred.
 */
export const APPLE_LOGO_RATIO = 0.45;

/** The side of the box Apple's logo is drawn in. */
export const APPLE_LOGO_SIZE = Math.round(METHOD_BUTTON_SIZE * APPLE_LOGO_RATIO);

/** What one button looks like: its fill and outline, the ink of its picture (and spinner), and how it looks while pressed. */
export interface MethodLook {
  fill: string;
  edge: string;
  ink: string;
  pressed: ViewStyle;
}

/** Passkey and Google: white with a gray outline and dark ink (`.si-tri button`), the same in both schemes. */
export const PLAIN_LOOK: MethodLook = {
  fill: WEB.white,
  edge: WEB.methodBorder,
  ink: WEB.label,
  pressed: { backgroundColor: '#F9FAFB' },
};

/**
 * Apple's logo-only button. Both items in it are either black or white, never another colour: black with a white logo
 * in the light scheme; white with a black logo in the dark scheme, with Apple's black outline because the card behind it
 * is white and a bare white button would vanish into it.
 */
export const APPLE_LOOKS: Record<ColorSchemeName, MethodLook> = {
  light: { fill: '#000000', edge: '#000000', ink: '#FFFFFF', pressed: { opacity: 0.75 } },
  dark: { fill: '#FFFFFF', edge: '#000000', ink: '#000000', pressed: { opacity: 0.75 } },
};

/** Google's four-colour "G", the website's own artwork (viewBox 48). */
function GoogleMark() {
  return (
    <Svg
      width={GLYPH_SIZE}
      height={GLYPH_SIZE}
      viewBox="0 0 48 48"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  );
}

/** Apple's own logo, the SF Symbol `apple.logo`, in one ink. It draws only on iOS, which is the only place the Apple button shows. */
function AppleLogo({ ink }: { ink: string }) {
  return (
    <SymbolView
      name="apple.logo"
      size={APPLE_LOGO_SIZE}
      tintColor={ink}
      type="monochrome"
      resizeMode="scaleAspectFit"
      fallback={null}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/**
 * One of the three buttons: a square with one picture in it, centred. All three are this component with the same size, radius
 * and outline width, so they cannot drift apart; only the look differs (Apple's is black or white). While its method runs it
 * shows a spinner in the same ink, and says "busy" to a screen reader. There is no visible word: the label is what a screen
 * reader says.
 */
function MethodButton({
  label,
  look,
  busy,
  disabled,
  onPress,
  testID,
  glyph,
}: {
  label: string;
  look: MethodLook;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
  testID: string;
  glyph: (ink: string) => React.ReactNode;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: look.fill, borderColor: look.edge },
        pressed ? look.pressed : null,
        disabled ? styles.buttonDimmed : null,
      ]}
    >
      {busy ? <Spinner size={GLYPH_SIZE - 4} thickness={2.5} color={look.ink} /> : glyph(look.ink)}
    </Pressable>
  );
}

function OrDivider() {
  // Decoration: a screen reader goes straight from the form to the buttons.
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.divider}>
      <View style={styles.rule} />
      <Text role="caption" style={{ color: WEB.muted }}>
        or
      </Text>
      <View style={styles.rule} />
    </View>
  );
}

export function SigninMethods({ signin, onSignedIn }: SigninMethodsProps) {
  const shared = useIsSharedDevice();
  const switches = useSigninSwitches(signin);
  const support = usePhoneSupport(switches.passkey, switches.apple);
  const scheme = useAppScheme();
  const [busy, setBusy] = useState<SigninMethod | null>(null);
  const [error, setError] = useState<string | null>(null);

  // One method at a time. A ref, because two quick taps arrive before the state has changed.
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (method: SigninMethod) => {
      if (running.current) return;
      running.current = true;
      setBusy(method);
      setError(null);

      const outcome = await FLOWS[method]();

      running.current = false;
      if (outcome.status === 'signed_in') onSignedIn?.(outcome.result);
      if (!mounted.current) return;
      setBusy(null);
      if (outcome.status === 'failed') setError(outcome.message);
    },
    [onSignedIn],
  );

  const showPasskey = switches.passkey && support.passkey;
  const showGoogle = switches.google;
  const showApple = switches.apple && support.apple;

  if (shared || (!showPasskey && !showGoogle && !showApple)) return null;

  const other = (method: SigninMethod) => busy !== null && busy !== method;

  return (
    <View testID="signin-methods" style={styles.container}>
      <OrDivider />

      <View testID="signin-methods-row" style={styles.row}>
        {showPasskey ? (
          <MethodButton
            testID="signin-passkey"
            label="Sign in with Passkey"
            look={PLAIN_LOOK}
            busy={busy === 'passkey'}
            disabled={other('passkey')}
            onPress={() => void run('passkey')}
            glyph={(ink) => <Icon name="key" size={GLYPH_SIZE} color={ink} />}
          />
        ) : null}

        {showGoogle ? (
          <MethodButton
            testID="signin-google"
            label="Sign in with Google"
            look={PLAIN_LOOK}
            busy={busy === 'google'}
            disabled={other('google')}
            onPress={() => void run('google')}
            glyph={() => <GoogleMark />}
          />
        ) : null}

        {showApple ? (
          <MethodButton
            testID="signin-apple"
            label="Sign in with Apple"
            look={APPLE_LOOKS[scheme]}
            busy={busy === 'apple'}
            disabled={other('apple')}
            onPress={() => void run('apple')}
            glyph={(ink) => <AppleLogo ink={ink} />}
          />
        ) : null}
      </View>

      <CardNotice testID="signin-methods-error" tone="error" text={error} />
    </View>
  );
}

export default SigninMethods;

const styles = StyleSheet.create({
  container: { width: '100%', gap: 11, marginTop: 2 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rule: { flex: 1, height: 1, backgroundColor: WEB.line },
  // Fixed-size squares in the middle of the row. There is no text in them, so nothing grows at a larger text size; the wrap is
  // only a safety net for a very narrow card.
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: METHOD_GAP },
  button: {
    width: METHOD_BUTTON_SIZE,
    height: METHOD_BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS,
    borderWidth: 1,
  },
  buttonDimmed: { opacity: 0.55 },
});
