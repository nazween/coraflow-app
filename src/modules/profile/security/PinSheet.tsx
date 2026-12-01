import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FormNotice } from '@/features/signin/components/FormNotice';
import { MESSAGE_PIN_MISMATCH, PIN_MAX_LENGTH, PIN_MIN_LENGTH } from '@/features/signin/schemas';
import { isApiError } from '@/lib/api';
import {
  Button,
  LinkButton,
  PIN_LENGTH,
  PinDots,
  PinPad,
  Sheet,
  Text,
  useTheme,
  type CodeStatus,
  type SheetProps,
} from '@/ui';

import { duration } from '@/ui/theme';

import { PIN_RULE, PIN_RULE_MORE, sentenceOf } from './copy';
import { isRecentAuthCancelled } from './withRecentAuth';

/** How long the red, shaking dots stay on show after a refused PIN before they empty: the shake, then a moment to see them. */
export const PIN_ERROR_HOLD_MS = duration.sheet + duration.morph;

type Step = 'enter' | 'confirm';

export interface PinSheetProps {
  /** The screen wants the sheet open. It gives each opening its own copy of the sheet (a new React key), so it starts empty. */
  open: boolean;
  /**
   * Hide the sheet for a moment because the password sheet is on top of it (one sheet at a time), or because the password was
   * confirmed and the save is finishing. What the person typed is kept and the sheet comes back when this turns false.
   */
  suspended: boolean;
  /** A PIN exists already: the sheet says "Change PIN" instead of "Set a PIN". */
  hasPin: boolean;
  /** The person closed the sheet. */
  onClose: () => void;
  /** Sends the PIN. Resolves `saved`, `ignored` (offline), or rejects with what to show. */
  onSave: (pin: string, confirmation: string) => Promise<'saved' | 'ignored'>;
  /** The server took the PIN. The screen closes the sheet. */
  onSaved: () => void;
  /** True while the password sheet is open, so that being pushed out by it is not taken for the person closing this one. */
  isPromptOpen: () => boolean;
  opener?: SheetProps['opener'];
}

/**
 * Sets or changes the PIN (PROF-08, PROF-09): the PIN pad and the dots, entered twice, then "Save PIN". "6 to 8 digits" is shown
 * under the pad, and the server's own sentence for a PIN it refuses (one repeated digit, a run, the date of birth) shows under
 * the dots with a shake, after which the person starts again with the first entry. Two entries that differ are caught here and
 * only the second is cleared.
 *
 * The pad has no Return key and a PIN may have 6, 7 or 8 digits, so nothing is sent until the person presses the button. Nothing
 * of the PIN is kept after the sheet is closed or the call is done.
 */
export function PinSheet({ open, suspended, hasPin, onClose, onSave, onSaved, isPromptOpen, opener }: PinSheetProps) {
  const { space } = useTheme();
  const [step, setStep] = useState<Step>('enter');
  const [first, setFirst] = useState('');
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState<CodeStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const locked = busy || status === 'error';

  /** Shows a refusal under the dots with the shake and the error haptic, then runs `after` once the dots have had their moment. */
  const refuse = (text: string, after: () => void) => {
    clearTimeout(timer.current);
    setStatus('error');
    setMessage(text);
    timer.current = setTimeout(() => {
      if (!mounted.current) return;
      setStatus('idle');
      after();
    }, PIN_ERROR_HOLD_MS);
  };

  const onDigit = (digit: string) => {
    if (locked || pin.length >= PIN_MAX_LENGTH) return;
    setPin(pin + digit);
    setMessage(null);
  };

  const onDelete = () => {
    if (locked || pin === '') return;
    setPin(pin.slice(0, -1));
    setMessage(null);
  };

  const startAgain = () => {
    if (busyRef.current) return;
    clearTimeout(timer.current);
    setStep('enter');
    setFirst('');
    setPin('');
    setStatus('idle');
    setMessage(null);
  };

  const save = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await onSave(first, pin);
      if (result === 'saved' && mounted.current) onSaved();
    } catch (error) {
      if (!mounted.current || isRecentAuthCancelled(error)) return;
      const refused = isApiError(error) && error.status === 422 ? (error.fields.pin?.[0] ?? error.fields.pin_confirmation?.[0]) : undefined;
      if (refused) {
        // The server does not like the PIN itself: its sentence, the shake, and the first entry again.
        refuse(refused, () => {
          setFirst('');
          setPin('');
          setStep('enter');
        });
      } else {
        setMessage(sentenceOf(error));
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const onPrimary = () => {
    if (locked || pin.length < PIN_MIN_LENGTH) return;
    if (step === 'enter') {
      setFirst(pin);
      setPin('');
      setMessage(null);
      setStep('confirm');
      return;
    }
    if (pin !== first) {
      refuse(MESSAGE_PIN_MISMATCH, () => setPin(''));
      return;
    }
    void save();
  };

  const title = hasPin ? 'Change PIN' : 'Set a PIN';
  const subtitle = step === 'enter' ? 'Choose a PIN for this phone' : 'Enter it again to confirm';

  return (
    <Sheet
      visible={open && !suspended}
      onClose={() => {
        // Pushed out by the password sheet: it is coming back, and what was typed stays.
        if (isPromptOpen()) return;
        onClose();
      }}
      title={title}
      subtitle={subtitle}
      dismissible={!busy}
      opener={opener}
    >
      <View testID="security-pin-sheet" style={styles.body}>
        <PinDots filled={pin.length} length={Math.max(PIN_LENGTH, pin.length)} status={status} style={[styles.dots, { marginTop: space.sm }]} />
        <View style={[styles.message, { minHeight: space.hit, paddingHorizontal: space.sm }]}>
          <FormNotice testID="security-pin-message" text={message} centered />
        </View>
        <PinPad onDigit={onDigit} onDelete={onDelete} busy={busy} />
        <Text role="subhead" tone="muted" style={[styles.rule, { marginTop: space.lg }]}>
          {PIN_RULE}
        </Text>
        <Text role="caption" tone="muted" style={styles.rule}>
          {PIN_RULE_MORE}
        </Text>
        <Button
          testID="security-pin-primary"
          label={step === 'enter' ? 'Continue' : 'Save PIN'}
          loading={busy}
          loadingLabel="Saving…"
          disabled={pin.length < PIN_MIN_LENGTH || status === 'error'}
          block
          onPress={onPrimary}
          style={{ marginTop: space.lg }}
        />
        {step === 'confirm' ? (
          <LinkButton testID="security-pin-again" label="Start again" onPress={startAgain} disabled={busy} style={[styles.again, { marginTop: space.xs }]} />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'stretch' },
  dots: { alignSelf: 'center' },
  message: { justifyContent: 'center' },
  rule: { textAlign: 'center' },
  again: { alignSelf: 'center' },
});
