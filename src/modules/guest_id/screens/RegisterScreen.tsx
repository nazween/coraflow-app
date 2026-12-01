import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { getDeviceInfo } from '@/lib/device';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  CheckRow,
  Field,
  LinkButton,
  OtpBoxes,
  Text,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type CodeStatus,
  type ErrorLike,
} from '@/ui';

import { registerDevice, removeMyDevice, verifyCode } from '../api';
import { CenteredPanel } from '../components/CenteredPanel';
import { ConsentText } from '../components/ConsentText';
import { GateFrame } from '../components/GateFrame';
import { clearDeviceSecret, getDeviceSecret, setDeviceSecret } from '../deviceSecret';
import {
  MESSAGE_CODE_LOCKED,
  MESSAGE_DEVICE_LIMIT,
  MESSAGE_SHARED,
  isCodeExpired,
  isDeviceLimit,
  isSharedRefusal,
  isTooManyTries,
  refusalOf,
  tooManyRegistrationsSentence,
} from '../errors';
import { useStaffId } from '../hooks';
import { deviceKey } from '../keys';
import { DEVICE_STATUSES, registerFormSchema, type DeviceState, type RegisterFormValues, type Verified } from '../schemas';

/** How long a wrong code stays red before the boxes empty (the shake itself is 360 ms). */
export const CODE_ERROR_HOLD_MS = 650;

/** How long the code boxes stay locked after a 429 when the server sends no Retry-After. */
export const CODE_LOCK_MS = 10 * 60 * 1000;

/** The lock of a 429: the server's Retry-After when it sent one, otherwise ten minutes. */
function lockMs(error: unknown): number {
  const seconds = isApiError(error) ? error.retryAfter : null;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : CODE_LOCK_MS;
}

type Step = 'form' | 'code';

export interface RegisterScreenProps {
  /** `code` when this phone already has a registration that waits for its e-mailed code. Default `form`. */
  initialStep?: Step;
  /** The code was right: the registration is done and the phone now waits for an Admin. */
  onDone?: () => void;
  /** The Back button. Default: leave the module. */
  onBack?: () => void;
}

/** What the cache says when this phone has no registration. */
const NO_DEVICE: DeviceState = { status: 'no_device', email_verified: false, device: null };

function isZodError(error: unknown): boolean {
  return error instanceof Error && error.name === 'ZodError';
}

/**
 * Register this phone for Guest ID (GID-04, GID-05): the consent text and a phone name, "Send code", then the six boxes for the
 * code that was e-mailed. The device secret the portal answers is kept in the secure store at once and goes nowhere else.
 *
 * The screen does not look at the server to know which step it is on: the entry screen passes `initialStep` (a registration
 * that is pending and not verified starts at the code), and the screen moves itself from the form to the code, and back to the
 * form for "Start again".
 */
export function RegisterScreen({ initialStep = 'form', onDone, onBack }: RegisterScreenProps) {
  const [step, setStep] = useState<Step>(initialStep);
  const client = useQueryClient();

  const handleVerified = useCallback(
    (verified: Verified) => {
      const known = (DEVICE_STATUSES as readonly string[]).includes(verified.status) ? (verified.status as DeviceState['status']) : 'pending';
      client.setQueryData(deviceKey(), (previous: { data: DeviceState } | undefined) => ({
        data: { status: known, email_verified: true, device: previous?.data.device ?? null },
        meta: {},
      }));
      void client.invalidateQueries({ queryKey: deviceKey(), refetchType: 'active' });
      onDone?.();
    },
    [client, onDone],
  );

  return (
    <GateFrame testID="guest-id-register-screen" onBack={onBack}>
      {step === 'form' ? (
        <RegisterForm onRegistered={() => setStep('code')} />
      ) : (
        <CodeStep onVerified={handleVerified} onStartAgain={() => setStep('form')} />
      )}
    </GateFrame>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Step 1: consent and phone name
// ---------------------------------------------------------------------------------------------------------

function RegisterForm({ onRegistered }: { onRegistered: () => void }) {
  const staffId = useStaffId();
  const online = useIsOnline();
  const { space } = useTheme();
  const [agreed, setAgreed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { control, handleSubmit, setError, clearErrors, setValue, getValues } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { device_name: '' },
  });
  const typed = useWatch({ control, name: 'device_name' });

  // The field starts with the phone's own name (its model), unless the person has typed something already.
  useEffect(() => {
    let alive = true;
    getDeviceInfo().then(
      (info) => {
        if (alive && getValues('device_name') === '') setValue('device_name', info.name);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [getValues, setValue]);

  /** One request at a time: a second press while the first is out sends nothing. */
  const run = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await handleSubmit(async ({ device_name }) => {
        setNotice(null);
        try {
          const registered = await registerDevice(device_name);
          try {
            await setDeviceSecret(staffId, registered.device_secret);
          } catch {
            // The portal made the registration but the phone could not keep its secret: the person must try again. The secret
            // is still in memory here, so remove that registration (best effort) to free its place among the two phones.
            void removeMyDevice(registered.device_secret).catch(() => undefined);
            if (mounted.current) setNotice("This phone couldn't save its Guest ID registration. Try again.");
            return;
          }
          haptic('success');
          onRegistered();
        } catch (error) {
          if (!mounted.current) return;
          if (isApiError(error) && error.isValidation() && error.fieldError('device_name')) {
            setError('device_name', { type: 'server', message: error.fieldError('device_name') });
          } else if (isDeviceLimit(error)) {
            setNotice(MESSAGE_DEVICE_LIMIT);
          } else if (isTooManyTries(error)) {
            setNotice(tooManyRegistrationsSentence(error));
          } else if (isSharedRefusal(error)) {
            setNotice(MESSAGE_SHARED);
          } else if (isZodError(error)) {
            setNotice("We couldn't finish registering this phone. Try again.");
          } else {
            haptic('error');
            toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
          }
        }
      })();
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const send = () => {
    requireOnline(() => void run(), { toast });
  };

  const blocker = !agreed ? 'Agree to the terms to send the code.' : typed.trim() === '' ? 'Enter a name for this phone.' : null;

  return (
    <View testID="guest-id-register-form" style={{ gap: space.md }}>
      <CenteredPanel
        icon="idcard"
        tone="sand"
        title="Register this phone"
        message="Guest ID shows guest names and passport photos, so every phone is approved by an Admin first. We will email you a code to confirm it is you."
      />
      <ConsentText />
      <CheckRow
        testID="guest-id-consent-check"
        label="I have read and agree to the terms above"
        value={agreed}
        onChange={setAgreed}
      />
      <Controller
        control={control}
        name="device_name"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="guest-id-device-name"
            label="Phone name"
            hint="Admins see this name when they approve the phone."
            value={field.value}
            onChange={(text) => {
              clearErrors('device_name');
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={send}
          />
        )}
      />
      {notice ? <Banner testID="guest-id-register-notice" tone="danger" title={notice} /> : null}
      <Button
        testID="guest-id-send-code"
        label="Send code"
        loading={busy}
        loadingLabel="Sending…"
        disabled={!online || blocker !== null}
        block
        onPress={send}
      />
      {blocker || !online ? (
        <Text role="caption" tone="muted" style={{ textAlign: 'center' }} testID="guest-id-send-code-reason">
          {!online ? 'Needs a connection' : blocker}
        </Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Step 2: the e-mailed code
// ---------------------------------------------------------------------------------------------------------

interface CodeStepProps {
  onVerified: (verified: Verified) => void;
  onStartAgain: () => void;
}

function CodeStep({ onVerified, onStartAgain }: CodeStepProps) {
  const staffId = useStaffId();
  const client = useQueryClient();
  const { space } = useTheme();
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<CodeStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lockTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(holdTimer.current);
      clearTimeout(lockTimer.current);
    };
  }, []);

  const clearCode = () => {
    setCode('');
    setStatus('idle');
  };

  const verify = async (digits: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const secret = await getDeviceSecret(staffId);
      if (secret === null) {
        // The phone has no registration to verify (it was removed or never saved).
        setExpired(true);
        setMessage("This phone's registration is gone. Start again.");
        clearCode();
        return;
      }
      const verified = await verifyCode(secret, digits);
      if (!mounted.current) return;
      setStatus('ok');
      onVerified(verified);
    } catch (error) {
      if (!mounted.current) return;
      if (isApiError(error) && error.isValidation()) {
        // A wrong code: the boxes shake and stay red for a moment, then empty for the next try.
        setStatus('error');
        setMessage(error.fieldError('code') ?? 'That code is not right. Try again.');
        holdTimer.current = setTimeout(() => {
          if (mounted.current) clearCode();
        }, CODE_ERROR_HOLD_MS);
      } else if (isCodeExpired(error)) {
        setExpired(true);
        setMessage('That code has expired.');
        clearCode();
      } else if (isTooManyTries(error)) {
        setLocked(true);
        setMessage(MESSAGE_CODE_LOCKED);
        clearCode();
        // The lock lasts as long as the server says (Retry-After), or ten minutes when it did not say; then the boxes open again.
        clearTimeout(lockTimer.current);
        lockTimer.current = setTimeout(() => {
          if (!mounted.current) return;
          setLocked(false);
          setMessage(null);
        }, lockMs(error));
      } else if (refusalOf(error) !== null) {
        setExpired(true);
        setMessage("This phone's registration was removed. Start again.");
        clearCode();
      } else {
        clearCode();
        setMessage(errorSentence(error as ErrorLike));
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  /** "Start again": removes this phone's unverified registration, forgets its secret and goes back to the form. */
  const startAgain = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const secret = await getDeviceSecret(staffId);
      if (secret !== null) {
        try {
          await removeMyDevice(secret);
        } catch (error) {
          // 409 no_device: the portal has no such registration any more, which is what we wanted.
          const gone = isApiError(error) && error.status === 409 && error.reason === 'no_device';
          if (!gone) throw error;
        }
      }
      await clearDeviceSecret(staffId);
      client.setQueryData(deviceKey(), { data: NO_DEVICE, meta: {} });
      if (mounted.current) onStartAgain();
    } catch (error) {
      if (!mounted.current) return;
      haptic('error');
      if (isApiError(error) && error.status === 409) {
        // Not removable: the phone was verified or approved meanwhile. Show what the portal says now.
        toast({ message: error.message, tone: 'danger' });
        void client.invalidateQueries({ queryKey: deviceKey(), refetchType: 'active' });
      } else {
        toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
      }
    } finally {
      if (mounted.current) setStarting(false);
    }
  };

  return (
    <View testID="guest-id-code-step" style={{ gap: space.md }}>
      <CenteredPanel
        icon="mail"
        tone="teal"
        title="Check your email"
        message="We sent a 6-digit code to your work email. It works for 10 minutes."
      />
      <OtpBoxes
        testID="guest-id-code"
        autoFocus
        value={code}
        disabled={expired || locked}
        onChange={(next) => {
          clearTimeout(holdTimer.current);
          if (status !== 'idle' || message) {
            setStatus('idle');
            setMessage(null);
          }
          setCode(next);
        }}
        onComplete={(digits) => void verify(digits)}
        status={status}
      />
      <View style={{ minHeight: 44, justifyContent: 'center' }}>
        {message ? (
          <Text
            testID="guest-id-code-message"
            role="subhead"
            tone={status === 'error' || expired || locked ? 'danger' : 'muted'}
            accessibilityLiveRegion="assertive"
            style={{ textAlign: 'center' }}
          >
            {message}
          </Text>
        ) : busy ? (
          <Text role="subhead" tone="muted" style={{ textAlign: 'center' }} testID="guest-id-code-checking">
            Checking the code…
          </Text>
        ) : null}
      </View>
      {expired ? (
        <Button
          testID="guest-id-start-again"
          label="Start again"
          variant="tinted"
          loading={starting}
          block
          onPress={() => requireOnline(() => void startAgain(), { toast })}
        />
      ) : (
        <View style={{ alignItems: 'center' }}>
          <LinkButton
            testID="guest-id-start-again-link"
            label="Didn't get a code? Start again"
            size="sm"
            disabled={starting || locked}
            onPress={() => requireOnline(() => void startAgain(), { toast })}
          />
        </View>
      )}
    </View>
  );
}
