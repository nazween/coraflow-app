import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { signOut, unlockApp, useSession, type UnlockResult } from '@/lib/auth';
import { LinkButton } from '@/ui/controls/LinkButton';
import { IconCircle } from '@/ui/display/IconCircle';
import { Screen } from '@/ui/layout/Screen';
import { confirm } from '@/ui/overlays/confirm';
import { Button } from '@/ui/primitives/Button';
import { Text } from '@/ui/primitives/Text';

type Stage = 'prompting' | 'idle' | 'failed' | 'unavailable';

/** Said when signing out from the lock screen did not work (the token could not be removed): still signed in, still locked. */
export const LEAVE_FAILED_MESSAGE = "We couldn't sign you out. Try again.";

/** What the screen says under the title, for each stage. */
export function lockMessage(stage: Stage): string {
  switch (stage) {
    case 'failed':
      return "That didn't work. Try again, or use your PIN or password.";
    case 'unavailable':
      return "Face ID or fingerprint isn't available right now. Use your PIN or password to get back in.";
    default:
      return 'Use Face ID or your fingerprint to continue.';
  }
}

/**
 * The lock screen (parity AUTH-17). On a personal phone whose owner turned the lock on, the app locks after a minute in
 * the background and on every cold start. The Face ID or fingerprint prompt opens as soon as the screen appears; a
 * button asks again; "Use PIN or password" signs out (the PIN secret of this phone stays, so the PIN screen comes next).
 * The way out is always on show: a broken sensor must never trap anybody behind the lock. A successful unlock changes the
 * session and the shell takes the lock screen down.
 */
export function LockScreen() {
  const { user } = useSession();
  const [stage, setStage] = useState<Stage>('prompting');
  const [leaveFailed, setLeaveFailed] = useState(false);
  const alive = useRef(true);
  const asking = useRef(false);

  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    setStage('prompting');
    let result: UnlockResult | null = null;
    try {
      result = await unlockApp();
    } catch {
      // A prompt that failed in a way nobody can fix: let the person leave by the other door.
    } finally {
      asking.current = false;
    }
    if (!alive.current) return;
    if (result === null || result.status === 'unavailable') setStage('unavailable');
    else if (result.status === 'failed') setStage('failed');
    else if (result.status === 'cancelled') setStage('idle');
    // 'success': the session is unlocked and this screen goes away.
  }, []);

  useEffect(() => {
    alive.current = true;
    void ask();
    return () => {
      alive.current = false;
    };
  }, [ask]);

  // Android's back button must not take the lock screen away and show the app under it.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);

  const leave = useCallback(async () => {
    setLeaveFailed(false);
    try {
      const result = await signOut({ reason: 'lock' });
      if (result !== 'needs_confirmation') return;
      const sure = await confirm({
        title: 'Leave without sending?',
        message: 'Some of your changes have not been sent yet. If you continue, they are lost.',
        confirmLabel: 'Use PIN or password',
        destructive: true,
      });
      if (sure) await signOut({ reason: 'lock', force: true });
    } catch {
      // The token could not be removed, so the person is still signed in (and still locked). Say so; the link stays
      // usable for another try.
      if (alive.current) setLeaveFailed(true);
    }
  }, []);

  const prompting = stage === 'prompting';
  const name = user?.name ? user.name.split(' ')[0] : null;

  return (
    <Screen scroll={false} testID="lock-screen">
      <View style={styles.center}>
        <IconCircle icon="lock" size="lg" tone="sky" />
        <Text role="title" tone="lagoon" accessibilityRole="header" style={styles.title}>
          {name ? `Welcome back, ${name}` : 'CoraFlow is locked'}
        </Text>
        <Text role="body" tone="muted" style={styles.message} testID="lock-message">
          {lockMessage(stage)}
        </Text>
        <Button
          testID="lock-unlock"
          label={stage === 'failed' || stage === 'unavailable' ? 'Try again' : 'Unlock'}
          icon="faceid"
          loading={prompting}
          onPress={() => void ask()}
          style={styles.button}
        />
        {leaveFailed ? (
          <Text role="subhead" tone="danger" style={styles.message} testID="lock-leave-error" accessibilityRole="alert">
            {LEAVE_FAILED_MESSAGE}
          </Text>
        ) : null}
        <LinkButton testID="lock-leave" label="Use PIN or password" onPress={() => void leave()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
  title: { textAlign: 'center', marginTop: 8 },
  message: { textAlign: 'center' },
  button: { marginTop: 12, minWidth: 220 },
});
