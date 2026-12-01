import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import { useRouter } from 'expo-router';

import { AuthScreen } from '../components/AuthScreen';
import type { RecoveryChannel } from '../schemas';
import { ForgotCodeStep } from './ForgotCodeStep';
import { ForgotPasswordStep } from './ForgotPasswordStep';
import { ForgotRequestStep } from './ForgotRequestStep';

type Step = 'request' | 'code' | 'password';

const TITLES: Record<Step, { title: string; subtitle: string }> = {
  request: { title: 'Forgot password', subtitle: "We'll send a 6-digit code to the phone or email we have for you." },
  code: { title: 'Enter the code', subtitle: 'It is valid for 10 minutes.' },
  password: { title: 'New password', subtitle: 'Choose a password you will remember.' },
};

/**
 * Forgot password (parity AUTH-06 and AUTH-07) in three steps on one screen:
 *   1. staff ID and where to send the code (WhatsApp or email), then the same confirmation for every id;
 *   2. the 6-digit code (OtpBoxes), with "Send a new code" allowed after 30 seconds;
 *   3. a new password, which signs this phone in.
 * The back button steps back (from the first step it leaves the flow). The reset ticket lives in memory only and is
 * dropped when the person steps back.
 */
export function ForgotPasswordScreen() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('request');
  const [staffId, setStaffId] = useState('');
  const [channel, setChannel] = useState<RecoveryChannel>('whatsapp');
  const [confirmation, setConfirmation] = useState('');
  const [ticket, setTicket] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendNow, setResendNow] = useState(false);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(auth)/sign-in');
  }, [router]);

  const back = useCallback(() => {
    if (step === 'request') {
      leave();
      return;
    }
    setTicket(null);
    setNotice(null);
    setResendNow(false);
    setStep('request');
  }, [leave, step]);

  // The Android back button steps back through the flow instead of leaving it.
  useEffect(() => {
    if (step === 'request') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [back, step]);

  const { title, subtitle } = TITLES[step];

  return (
    <AuthScreen
      testID="forgot-screen"
      title={title}
      subtitle={subtitle}
      leading={{ icon: 'chev-l', label: step === 'request' ? 'Back to sign in' : 'Back', onPress: back }}
    >
      {step === 'request' ? (
        <ForgotRequestStep
          initial={{ staffId, channel }}
          notice={notice}
          onSent={(sent) => {
            setStaffId(sent.staffId);
            setChannel(sent.channel);
            setConfirmation(sent.message);
            setNotice(null);
            setResendNow(false);
            setStep('code');
          }}
        />
      ) : null}

      {step === 'code' ? (
        <ForgotCodeStep
          staffId={staffId}
          channel={channel}
          message={confirmation}
          notice={notice}
          resendNow={resendNow}
          onVerified={(resetTicket) => {
            setTicket(resetTicket);
            setNotice(null);
            setStep('password');
          }}
        />
      ) : null}

      {step === 'password' && ticket ? (
        <ForgotPasswordStep
          resetTicket={ticket}
          onTicketRefused={(message) => {
            // The code is spent: a new one is needed, and "Send a new code" is allowed straight away.
            setTicket(null);
            setNotice(message);
            setResendNow(true);
            setStep('code');
          }}
        />
      ) : null}
    </AuthScreen>
  );
}
