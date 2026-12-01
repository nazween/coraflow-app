import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { isApiError } from '@/lib/api';
import { LinkButton } from '@/ui/controls/LinkButton';
import { OtpBoxes } from '@/ui/controls/OtpBoxes';
import type { CodeStatus } from '@/ui/controls/feedback';
import { Text } from '@/ui/primitives/Text';

import { describeError, lockoutSentence } from '../components/errors';
import { FormNotice } from '../components/FormNotice';
import { useMountedRef } from '../components/hooks';
import { RESEND_AFTER_SECONDS, requestResetCode, verifyResetCode } from '../recovery';
import type { RecoveryChannel } from '../schemas';

/** How long a wrong code stays red before the boxes empty (the shake itself is 360 ms). */
export const CODE_ERROR_HOLD_MS = 650;

export interface ForgotCodeStepProps {
  staffId: string;
  channel: RecoveryChannel;
  /** The confirmation sentence of step 1. It is the same for every staff id. */
  message: string;
  /** A sentence to show above the code (for example "this reset link has expired"). */
  notice?: string | null;
  /** Start with "Send a new code" already allowed (the ticket expired, so a new code is needed at once). */
  resendNow?: boolean;
  /** The code was right. Keep the ticket in memory only. */
  onVerified: (resetTicket: string) => void;
}

/**
 * Step 2 of the forgot-password flow: the six digits (OtpBoxes, which fills from an SMS or a paste) and "Send a new
 * code", which is allowed 30 seconds after the last one. The sixth digit checks the code at once.
 */
export function ForgotCodeStep({ staffId, channel, message, notice, resendNow = false, onVerified }: ForgotCodeStepProps) {
  const mounted = useMountedRef();
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<CodeStatus>('idle');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [sentAgain, setSentAgain] = useState(false);
  const busyRef = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // The resend wait is a moment in time, so it stays right even if the timer pauses while the app sleeps.
  const [resendAt, setResendAt] = useState(() => Date.now() + (resendNow ? 0 : RESEND_AFTER_SECONDS * 1000));
  const [now, setNow] = useState(() => Date.now());
  const secondsLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const counting = secondsLeft > 0;
  useEffect(() => {
    if (!counting) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [counting]);

  useEffect(() => () => clearTimeout(holdTimer.current), []);

  const clearCode = useCallback(() => {
    setCode('');
    setStatus('idle');
  }, []);

  const verify = async (digits: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setBanner(null);
    try {
      const checked = await verifyResetCode({ staffId, code: digits });
      if (mounted.current) onVerified(checked.resetTicket);
    } catch (error) {
      if (!mounted.current) return;
      if (isApiError(error) && error.status === 422 && error.fields.otp) {
        // A wrong or expired code: the boxes shake and stay red for a moment, then empty for the next try.
        setStatus('error');
        setBanner(error.fields.otp[0]);
        holdTimer.current = setTimeout(() => {
          if (mounted.current) clearCode();
        }, CODE_ERROR_HOLD_MS);
      } else {
        clearCode();
        setBanner(isApiError(error) && error.status === 429 ? lockoutSentence(error) : describeError(error).banner);
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const resend = async () => {
    if (resending || secondsLeft > 0) return;
    setResending(true);
    setBanner(null);
    try {
      await requestResetCode({ staffId, channel });
      if (!mounted.current) return;
      clearTimeout(holdTimer.current);
      clearCode();
      setSentAgain(true);
      setResendAt(Date.now() + RESEND_AFTER_SECONDS * 1000);
      setNow(Date.now());
    } catch (error) {
      if (mounted.current) setBanner(describeError(error).banner);
    } finally {
      if (mounted.current) setResending(false);
    }
  };

  const resendLabel = secondsLeft > 0 ? `Send a new code in ${secondsLeft} s` : 'Send a new code';

  return (
    <View>
      <FormNotice testID="forgot-code-notice" tone="info" text={notice} style={styles.notice} />

      <Text testID="forgot-confirmation" role="body" tone="muted" style={styles.confirmation}>
        {message}
      </Text>

      <OtpBoxes
        testID="forgot-code"
        autoFocus
        value={code}
        onChange={(next) => {
          clearTimeout(holdTimer.current);
          if (status !== 'idle' || banner) {
            setStatus('idle');
            setBanner(null);
          }
          setCode(next);
        }}
        onComplete={(digits) => void verify(digits)}
        status={status}
      />

      <View style={styles.message}>
        <FormNotice testID="forgot-code-banner" text={banner} centered />
        {busy && !banner ? (
          <Text role="subhead" tone="muted" style={styles.again} testID="forgot-checking">
            Checking the code…
          </Text>
        ) : null}
        {sentAgain && !banner && !busy ? (
          <Text role="subhead" tone="muted" style={styles.again} testID="forgot-sent-again">
            We sent another code. Only the newest one works.
          </Text>
        ) : null}
      </View>

      <View style={styles.resend}>
        <LinkButton
          testID="forgot-resend"
          label={resendLabel}
          accessibilityLabel={secondsLeft > 0 ? `Send a new code, available in ${secondsLeft} seconds` : 'Send a new code'}
          disabled={secondsLeft > 0 || resending}
          onPress={() => void resend()}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { marginBottom: 12 },
  confirmation: { marginHorizontal: 4, marginBottom: 20 },
  message: { minHeight: 44, justifyContent: 'center', marginTop: 12 },
  again: { textAlign: 'center' },
  resend: { alignItems: 'center', marginTop: 8 },
});
