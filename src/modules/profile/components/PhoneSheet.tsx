import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { isApiError } from '@/lib/api';
import { Banner, Button, Field, IconCircle, LinkButton, OtpBoxes, Sheet, Text, toast, useTheme, type SheetProps } from '@/ui';

import { sendPhoneCode, verifyPhoneCode, type PendingPhone } from '../api';
import { OTP_TRIES, PHONE_PREFIX, internationalNumber, localDigits, phoneProblem, MESSAGE_PHONE_START } from '../schemas';
import type { PhoneMode } from './ContactCard';
import { describeFailure, fieldMessage, formatClock, formatPhone, retryWait, waitSentence } from './format';
import { useAfterWrite, useCountdown, useMountedRef, whenOnline } from './hooks';

/** The success page stays a moment, then the sheet closes (mockup: 1.2 s). */
export const DONE_CLOSE_MS = 1200;
/** The boxes turn teal one after another before the done page takes over. */
export const OK_WAVE_MS = 450;
/** A wrong code shakes, then the boxes clear (mockup: 600 ms). */
export const WRONG_CLEAR_MS = 600;

type Step = 'num' | 'code' | 'done';
type CodeStatus = 'idle' | 'error' | 'ok';
/** Why the boxes cannot take a code any more: three wrong tries, ten minutes passed, or the server has no code for this number. */
type Lock = 'tries' | 'expired' | 'no_code';

/**
 * What the hint says when the boxes stop taking a code. With "Send a new code" on screen it names that link. Without it (the code
 * step reopened from a waiting change: the app only knows the masked number, and a request without a number would go to the saved
 * one and drop the change) the only way on is to enter the number again.
 */
export function lockHint(lock: Lock, canSendAgain: boolean): string {
  const next = canSendAgain ? 'Send a new code.' : 'Enter your number again to get a new one.';
  if (lock === 'expired') return `That code has expired. ${next}`;
  if (lock === 'no_code') return `That code can no longer be used. ${next}`;
  return `Too many tries. ${next}`;
}

export interface PhoneSheetProps {
  /** How the sheet opens, or null while it is closed. */
  mode: PhoneMode | null;
  /** The saved number, whole. */
  savedPhone: string | null;
  /** A number change that waits for its code (from the profile). */
  pending: PendingPhone | null;
  onClose: () => void;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: SheetProps['opener'];
}

/** Seconds from now until an ISO 8601 moment; 0 when it has passed or cannot be read. */
function secondsUntilIso(iso: string): number {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : 0;
}

/**
 * The phone sheet (PROF-03, ADDITIONS.md 7.3): three steps in one sheet.
 *
 *  1. `num`: the new number (+960 and seven digits), "Send code on WhatsApp" -> POST /me/phone/otp {phone_number}.
 *  2. `code`: six boxes, "Expires in 10:00", the tries left, "Send a new code in 0:30" -> POST /me/phone/verify {otp}.
 *  3. `done`: "Number verified", then the sheet closes by itself and a toast says so.
 *
 * "Verify" for an unverified saved number opens it at the code step and asks for the code at once (no number is sent). "Enter
 * code" for a change that waits (`pending_phone`) opens it at the code step without asking: the code is already on its way.
 * Closing at the code step changes nothing on the server; the row keeps saying "Not checked yet" with "Enter code".
 */
export function PhoneSheet({ mode, savedPhone, pending, onClose, opener }: PhoneSheetProps) {
  return (
    <Sheet
      visible={mode !== null}
      onClose={onClose}
      opener={opener}
      accessibilityLabel={mode === 'verify' ? 'Verify your phone number' : 'Change your phone number'}
    >
      {mode !== null ? <PhoneFlow mode={mode} savedPhone={savedPhone} pending={pending} onClose={onClose} /> : null}
    </Sheet>
  );
}

interface FlowProps {
  mode: PhoneMode;
  savedPhone: string | null;
  pending: PendingPhone | null;
  onClose: () => void;
}

function PhoneFlow({ mode, savedPhone, pending, onClose }: FlowProps) {
  const { space } = useTheme();
  const mounted = useMountedRef();
  const afterWrite = useAfterWrite();

  // A code for a waiting change is already on its way: its ten minutes run from when it was sent, which the profile knows.
  const expiry = useCountdown(mode === 'enter' && pending ? () => secondsUntilIso(pending.expiresAt) : undefined);
  const resend = useCountdown();
  const { start: startExpiry } = expiry;
  const { start: startResend } = resend;

  const [step, setStep] = useState<Step>(mode === 'change' ? 'num' : 'code');
  const [digits, setDigits] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(mode === 'verify');
  const [codeSent, setCodeSent] = useState(mode === 'enter');
  /** A code was asked for in this sheet, so its number (or the saved one) is known and "Send a new code" can ask again. */
  const [askedHere, setAskedHere] = useState(false);
  const [sentTo, setSentTo] = useState(mode === 'enter' && pending ? formatPhone(pending.masked) : formatPhone(savedPhone));
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<CodeStatus>('idle');
  const [triesLeft, setTriesLeft] = useState<number | null>(null);
  const [locked, setLocked] = useState<Lock | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifiedNumber, setVerifiedNumber] = useState('');

  /** The whole number the last code went to, so "Send a new code" can send it again. Null when it went to the saved one. */
  const lastNumber = useRef<string | null>(null);
  const busy = useRef(false);
  const finished = useRef(false);

  // ---- asking for a code ----------------------------------------------------------------------------------------------

  const request = async (number: string | undefined, from: Step) => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setNotice(null);
    setFieldError(null);
    try {
      const answer = await sendPhoneCode(number);
      // The portal now holds the new number as `pending_phone` (or sent a code to the saved one): the row behind the sheet reads
      // the server again, also when the sheet was closed while the request was out (acceptance 10). The refresh only uses the
      // query client and the auth core, so it is safe after the sheet has gone.
      void afterWrite();
      if (!mounted.current) return;
      lastNumber.current = number ?? null;
      setSentTo(formatPhone(answer.sentTo) || formatPhone(savedPhone));
      startExpiry(answer.expiresIn);
      startResend(answer.resendIn);
      setTriesLeft(OTP_TRIES);
      setLocked(null);
      setCode('');
      setStatus('idle');
      setHint(null);
      setCodeSent(true);
      setAskedHere(true);
      setStep('code');
    } catch (error) {
      if (!mounted.current) return;
      const message = fieldMessage(error, 'phone_number');
      if (from === 'num' && message) {
        setFieldError(message);
      } else {
        const wait = retryWait(error);
        if (wait !== null && from === 'code') startResend(wait);
        setNotice(describeFailure(error));
      }
    } finally {
      busy.current = false;
      if (mounted.current) setSending(false);
    }
  };

  // "Verify" for the saved number: the code goes out as soon as the sheet opens.
  const asked = useRef(false);
  useEffect(() => {
    if (mode !== 'verify' || asked.current) return;
    asked.current = true;
    void request(undefined, 'code');
    // Once, on open: `request` reads the latest state itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendNumber = () => {
    const problem = phoneProblem(digits);
    if (problem) {
      setFieldError(problem);
      return;
    }
    whenOnline(() => void request(internationalNumber(digits), 'num'));
  };

  const sendAgain = () => {
    if (resend.left > 0) return;
    whenOnline(() => void request(lastNumber.current ?? undefined, 'code'));
  };

  const useAnotherNumber = () => {
    setStep('num');
    setNotice(null);
    setHint(null);
    setCode('');
  };

  // ---- checking the code ----------------------------------------------------------------------------------------------

  const failCode = (error: unknown) => {
    if (isApiError(error) && error.status === 422 && error.fields.otp) {
      const tries = typeof error.extra.tries_left === 'number' ? error.extra.tries_left : null;
      if (tries !== null) setTriesLeft(tries);
      // A stopped code's sentence is worded at render time (lockHint), from what is on screen then.
      if (error.reason === 'expired') {
        setLocked('expired');
      } else if (error.reason === 'no_code') {
        setLocked('no_code');
      } else if (error.reason === 'locked' || tries === 0) {
        setLocked('tries');
      } else if (tries !== null) {
        setHint(`That code didn’t match. ${tries} ${tries === 1 ? 'try' : 'tries'} left.`);
      } else {
        setHint(fieldMessage(error, 'otp') ?? "That code didn’t match.");
      }
      setStatus('error');
      return;
    }
    const wait = retryWait(error);
    if (wait !== null) {
      setLocked('tries');
      setHint(`Too many tries. ${waitSentence(wait)}`);
      setStatus('error');
      return;
    }
    // No answer about the code (no connection, a server fault): no try was used, so the boxes just clear.
    setHint("Couldn’t check the code. Check your connection and try again.");
    setCode('');
  };

  const verify = async (value: string) => {
    if (verifying) return;
    setVerifying(true);
    setHint(null);
    try {
      const answer = await verifyPhoneCode(value);
      // Read the profile again before anything else, so a sheet closed while the code was being checked still shows "Verified".
      void afterWrite();
      if (!mounted.current) return;
      setVerifiedNumber(answer.phoneNumber);
      setStatus('ok');
    } catch (error) {
      if (mounted.current) failCode(error);
    } finally {
      if (mounted.current) setVerifying(false);
    }
  };

  // A wrong code shakes, then the boxes clear.
  useEffect(() => {
    if (status !== 'error') return;
    const timer = setTimeout(() => {
      setCode('');
      setStatus('idle');
    }, WRONG_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [status]);

  // A right code: the boxes turn teal one after another, then the done page.
  useEffect(() => {
    if (status !== 'ok') return;
    const timer = setTimeout(() => setStep('done'), OK_WAVE_MS);
    return () => clearTimeout(timer);
  }, [status]);

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    onClose();
    toast({ message: 'Phone number verified' });
  };

  // The done page closes the sheet after a moment.
  useEffect(() => {
    if (step !== 'done') return;
    const timer = setTimeout(finish, DONE_CLOSE_MS);
    return () => clearTimeout(timer);
    // `finish` only reads refs and props that do not change while the page is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // ---- what to show ---------------------------------------------------------------------------------------------------

  const expired = codeSent && expiry.active && expiry.left === 0;
  const stopped: Lock | null = locked ?? (expired ? 'expired' : null);
  const boxesOff = sending || verifying || stopped !== null || status === 'ok';
  /** "Send a new code" can ask again: always, except on a waiting change reopened here before a code was asked for in this sheet. */
  const canSendAgain = mode !== 'enter' || askedHere;
  const shownHint = hint ?? (stopped ? lockHint(stopped, canSendAgain) : null);

  const startProblem = digits.length > 0 && digits[0] !== '7' && digits[0] !== '9' ? MESSAGE_PHONE_START : null;
  const shown = digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits;

  const heading = (text: string) => (
    <Text role="title2" tone="lagoon" accessibilityRole="header" style={{ textAlign: 'center' }}>
      {text}
    </Text>
  );

  if (step === 'done') {
    return (
      <View testID="phone-step-done" style={{ alignItems: 'center', gap: space.md, paddingBottom: space.lg }}>
        <IconCircle icon="check" tone="teal" size="lg" />
        {heading('Number verified')}
        <Text role="body" tone="muted" style={{ textAlign: 'center' }}>
          {`WhatsApp messages now go to ${formatPhone(verifiedNumber)}.`}
        </Text>
        <Button label="Done" variant="secondary" block onPress={finish} testID="phone-done" />
      </View>
    );
  }

  if (step === 'num') {
    return (
      <View testID="phone-step-num" style={{ gap: space.md, paddingBottom: space.lg }}>
        {heading(savedPhone ? 'Change your phone number' : 'Add your phone number')}
        <Text role="body" tone="muted" style={{ textAlign: 'center' }}>
          We’ll send a 6-digit code on WhatsApp to check the number is yours.
        </Text>
        <Field
          testID="phone-number-field"
          label="New number"
          prefix={PHONE_PREFIX}
          value={shown}
          onChange={(text) => {
            setFieldError(null);
            setNotice(null);
            setDigits(localDigits(text));
          }}
          keyboardType="number-pad"
          autoComplete="tel-national"
          textContentType="telephoneNumber"
          placeholder="7XX XXXX"
          hint="7 digits for a Maldives number."
          error={fieldError ?? startProblem ?? undefined}
          returnKeyType="send"
          onSubmitEditing={sendNumber}
          autoFocus
        />
        {notice ? <Banner testID="phone-notice" tone="danger" title={notice} /> : null}
        <Button
          testID="phone-send-code"
          label="Send code on WhatsApp"
          icon="msg"
          block
          disabled={phoneProblem(digits) !== null}
          loading={sending}
          onPress={sendNumber}
        />
      </View>
    );
  }

  // step === 'code'
  const tries = triesLeft === null ? null : `${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left`;
  return (
    <View testID="phone-step-code" style={{ gap: space.md, paddingBottom: space.lg }}>
      {heading('Enter the code')}
      <Text role="body" tone="muted" style={{ textAlign: 'center' }}>
        {sending && !codeSent ? 'Sending a code on WhatsApp…' : codeSent ? `Sent on WhatsApp to ${sentTo}.` : 'We could not send the code.'}
      </Text>

      {notice ? <Banner testID="phone-notice" tone="danger" title={notice} /> : null}

      {codeSent || sending ? (
        <>
          <OtpBoxes
            testID="phone-otp"
            value={code}
            onChange={(next) => {
              setHint(null);
              setCode(next);
            }}
            onComplete={(full) => void verify(full)}
            status={status}
            disabled={boxesOff}
            autoFocus
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignSelf: 'center', width: 304, columnGap: 8 }}>
            <Text role="caption" tone="muted" tabular testID="phone-expiry">
              {expired ? 'Code expired' : expiry.active ? `Expires in ${formatClock(expiry.left)}` : ''}
            </Text>
            {tries ? (
              <Text role="caption" tone="muted" tabular testID="phone-tries">
                {tries}
              </Text>
            ) : null}
          </View>
          {shownHint ? (
            <Text role="caption" tone="danger" accessibilityRole="alert" testID="phone-hint" style={{ textAlign: 'center' }}>
              {shownHint}
            </Text>
          ) : null}
        </>
      ) : (
        <Button testID="phone-try-again" label="Try again" block loading={sending} onPress={() => whenOnline(() => void request(undefined, 'code'))} />
      )}

      {codeSent && canSendAgain ? (
        <LinkButton
          testID="phone-resend"
          label={resend.left > 0 ? `Send a new code in ${formatClock(resend.left)}` : 'Send a new code'}
          disabled={resend.left > 0 || sending}
          onPress={sendAgain}
          style={{ alignSelf: 'center' }}
        />
      ) : null}
      {/* A way back in a multi-step sheet (sheets.md: the Back button leads to the previous step): the number may have been mistyped. */}
      {/* Without "Send a new code", a stopped code's only way on is this link, and the hint above names it in the same words. */}
      <LinkButton
        testID="phone-other-number"
        label={!canSendAgain && stopped ? 'Enter the number again' : 'Use a different number'}
        disabled={sending}
        onPress={useAnotherNumber}
        style={{ alignSelf: 'center' }}
      />
    </View>
  );
}
