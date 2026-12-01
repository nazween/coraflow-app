import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FormNotice } from '@/features/signin/components/FormNotice';
import { Button, IconCircle, LinkButton, Sheet, Spinner, Text, useTheme, type SheetProps } from '@/ui';

import { sentenceOf } from './copy';
import { isRecentAuthCancelled } from './withRecentAuth';

type Step = 'intro' | 'scan' | 'done';

export interface PasskeySheetProps {
  /** The screen wants the sheet open. It gives each opening its own copy of the sheet (a new React key), so it starts at the introduction. */
  open: boolean;
  /** Hide the sheet for a moment because the password sheet is on top of it. The step is kept and the sheet comes back. */
  suspended: boolean;
  /** The person closed the sheet (or pressed "Not now" or "Done"). */
  onClose: () => void;
  /** Asks the server and the phone. Resolves `added` or `cancelled` (the person closed the phone's own sheet), or rejects with what to show. */
  onAdd: () => Promise<'added' | 'cancelled'>;
  /** True while the password sheet is open, so that being pushed out by it is not taken for the person closing this one. */
  isPromptOpen: () => boolean;
  opener?: SheetProps['opener'];
}

/**
 * Adds a passkey (PROF-10), as the mockup's "Add a passkey" sheet: an introduction, the phone's own Face ID (or screen lock) step,
 * and "Passkey added". Pressing Continue asks the server for a challenge, hands its options to `react-native-passkeys` and sends the
 * phone's answer back unchanged (`useSecurityActions.addPasskey`).
 *
 * Closing the phone's own sheet is silent: the sheet goes back to the introduction without a word. Every refusal (a passkey for
 * this device exists already, the phone cannot create one) shows its one sentence under the text, and the person may try again.
 * The sheet cannot be closed while the phone's own sheet is up.
 */
export function PasskeySheet({ open, suspended, onClose, onAdd, isPromptOpen, opener }: PasskeySheetProps) {
  const { space } = useTheme();
  const [step, setStep] = useState<Step>('intro');
  const [message, setMessage] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const add = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setMessage(null);
    setStep('scan');
    try {
      const outcome = await onAdd();
      if (mounted.current) setStep(outcome === 'added' ? 'done' : 'intro');
    } catch (error) {
      if (!mounted.current) return;
      setStep('intro');
      if (!isRecentAuthCancelled(error)) setMessage(sentenceOf(error));
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <Sheet
      visible={open && !suspended}
      onClose={() => {
        // Pushed out by the password sheet: it is coming back, and the step stays.
        if (isPromptOpen()) return;
        onClose();
      }}
      accessibilityLabel="Add a passkey"
      dismissible={step !== 'scan'}
      detents={['fit']}
      opener={opener}
    >
      <View testID="security-passkey-sheet" style={styles.body}>
        {step === 'intro' ? (
          <>
            <IconCircle icon="key" tone="sky" size="lg" />
            <Text role="section" tone="lagoon" accessibilityRole="header" style={[styles.heading, { marginTop: space.md }]}>
              Add a passkey
            </Text>
            <Text role="body" tone="muted" style={styles.text}>
              Your passkey stays on this phone. Next time, sign in with Face ID or your screen lock instead of typing your password. It
              can&rsquo;t be phished or forgotten.
            </Text>
            <FormNotice testID="security-passkey-message" text={message} centered style={{ marginTop: space.md }} />
            <Button
              testID="security-passkey-continue"
              label="Continue"
              block
              onPress={() => void add()}
              style={{ marginTop: space.lg }}
            />
            <LinkButton testID="security-passkey-not-now" label="Not now" onPress={onClose} style={{ marginTop: space.xs }} />
          </>
        ) : null}

        {step === 'scan' ? (
          <>
            <IconCircle icon="faceid" tone="sky" size="lg" />
            <Text role="section" tone="lagoon" accessibilityRole="header" style={[styles.heading, { marginTop: space.md }]}>
              Confirm it is you
            </Text>
            <Text role="body" tone="muted" style={styles.text}>
              Use Face ID or your screen lock to create the passkey.
            </Text>
            <View accessible accessibilityLabel="Waiting for your phone" accessibilityRole="progressbar" style={{ marginTop: space.lg }}>
              <Spinner testID="security-passkey-spinner" />
            </View>
          </>
        ) : null}

        {step === 'done' ? (
          <>
            <IconCircle icon="check" tone="teal" size="lg" />
            <Text role="section" tone="lagoon" accessibilityRole="header" style={[styles.heading, { marginTop: space.md }]}>
              Passkey added
            </Text>
            <Text role="body" tone="muted" style={styles.text}>
              Next time, choose &ldquo;Sign in with a passkey&rdquo; on the sign-in screen.
            </Text>
            <Button
              testID="security-passkey-done"
              label="Done"
              variant="secondary"
              block
              onPress={onClose}
              style={{ marginTop: space.lg }}
            />
          </>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center' },
  heading: { textAlign: 'center' },
  text: { textAlign: 'center' },
});
