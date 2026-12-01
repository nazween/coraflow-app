import { zodResolver } from '@hookform/resolvers/zod';
import React, { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { isApiError, newIdempotencyKey } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import { Button, Field, Sheet, Text, TextArea, errorSentence, haptic, toast, useSheet, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import { isRateLimited, mayHaveBeenSent, sendTestMessage } from '../api';
import { useWhatsAppStatus } from '../hooks';
import {
  COUNTRY_PREFIX,
  NUMBER_DIGITS,
  TEST_MESSAGE_MAX,
  formatNumber,
  localDigits,
  testMessageBody,
  testMessageFormSchema,
  type TestMessageFormValues,
} from '../schemas';
import { statusIsConnected } from '../waState';

function stillUnsureSentence(error: unknown): string {
  if (isApiError(error) && error.status === 409) {
    return "The first message is still being sent. Wait a moment, then tap Send again: it won't be sent twice.";
  }
  if (isApiError(error) && error.isNetwork()) {
    return "No answer from the portal. Tap Send again to retry: a message that already went out won't be sent twice.";
  }
  // The portal's own sentence (for example the gateway's 502) when it gave one, else a plain one.
  if (isApiError(error) && error.code !== 'server_error' && error.message) return error.message;
  return "The portal couldn't confirm the message. Tap Send again to retry: a message that already went out won't be sent twice.";
}

export const WAIT_BEFORE_ANOTHER_MESSAGE = 'Wait a minute before sending another test message.';
export const CONNECT_FIRST_HINT = 'Connect WhatsApp first.';
export const NEEDS_CONNECTION_HINT = 'Needs a connection.';

/**
 * The message that was sent (or may have been) and the key it went under. After an answer that never arrived the person may
 * tap Send again; the repeat of the very same message goes under the same key, so the server replays its first answer
 * instead of sending a second message. The sheet's owner keeps it, because the sheet's content is rebuilt on every open.
 */
export interface PendingSend {
  fingerprint: string;
  key: string;
}

export interface TestMessageSheetProps {
  visible: boolean;
  /** The control that opened the sheet; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  /** The person closed the sheet (swipe, scrim, close button, back), or the message went out and the sheet closed itself. */
  onClose: () => void;
}

/**
 * "Send a test WhatsApp" (mockup phone 10, SET-08): a +960 number field, an optional message and "Send test message". This
 * sends a REAL WhatsApp message from the resort phone, so:
 *  - it goes out only when the person taps the button, never by itself, and never again by itself;
 *  - the button is disabled (with "Connect WhatsApp first.") while the card says the phone is not connected, and offline;
 *  - one tap sends one request (a second tap while it is out does nothing), and the request carries an Idempotency-Key.
 */
export function TestMessageSheet({ visible, opener, onClose }: TestMessageSheetProps) {
  const pendingRef = useRef<PendingSend | null>(null);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Send a test WhatsApp"
      subtitle="A short message goes out from the resort phone."
      detents={['fit']}
      opener={opener}
    >
      <TestMessageForm pendingRef={pendingRef} />
    </Sheet>
  );
}

function TestMessageForm({ pendingRef }: { pendingRef: React.MutableRefObject<PendingSend | null> }) {
  const online = useIsOnline();
  const { space } = useTheme();
  const sheet = useSheet();
  const status = useWhatsAppStatus();
  const connected = statusIsConnected(status.data);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { control, handleSubmit, setError, clearErrors } = useForm<TestMessageFormValues>({
    resolver: zodResolver(testMessageFormSchema),
    defaultValues: { phone: '', message: '' },
  });

  /** Validates, sends ONE request, and puts every answer where the person can see it. */
  const sendValid = async (values: TestMessageFormValues) => {
    const body = testMessageBody(values);
    const fingerprint = JSON.stringify(body);
    const key = pendingRef.current?.fingerprint === fingerprint ? pendingRef.current.key : newIdempotencyKey();
    try {
      const answer = await sendTestMessage(body, key);
      pendingRef.current = null;
      if (!answer.ok) {
        haptic('error');
        toast({ message: answer.message || 'The test message was not sent.', tone: 'danger' });
        return;
      }
      haptic('success');
      toast({ message: `Test message sent to ${formatNumber(localDigits(values.phone))}` });
      sheet.dismiss();
    } catch (error) {
      if (mayHaveBeenSent(error)) {
        // The answer does not prove that nothing went out, so a repeat of the same message goes under the same key: the
        // server then replays the first answer, or says the first send is still running, instead of sending it twice.
        pendingRef.current = { fingerprint, key };
        haptic('error');
        toast({ message: stillUnsureSentence(error), tone: 'danger' });
        return;
      }
      // A clear refusal (422, 409 conflict, 429, 403, ...): nothing was sent, so the next tap is a new message.
      pendingRef.current = null;
      if (isApiError(error) && error.isValidation()) {
        const phone = error.fieldError('phone_number');
        const text = error.fieldError('message');
        if (phone) setError('phone', { type: 'server', message: phone });
        if (text) setError('message', { type: 'server', message: text });
        if (phone || text) return;
      }
      haptic('error');
      toast({
        message: isRateLimited(error) ? WAIT_BEFORE_ANOTHER_MESSAGE : errorSentence((error ?? null) as ErrorLike | null),
        tone: 'danger',
      });
    }
  };

  /** One request at a time: a second tap while the first is out sends nothing. */
  const run = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await handleSubmit(sendValid)();
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const send = () => {
    if (!connected) return;
    requireOnline(() => void run(), { toast });
  };

  return (
    <>
      <Controller
        control={control}
        name="phone"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="wa-test-phone"
            label="SEND TO"
            prefix={COUNTRY_PREFIX}
            value={field.value}
            onChange={(text) => {
              clearErrors('phone');
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            hint={`The ${NUMBER_DIGITS} digits that come after ${COUNTRY_PREFIX}.`}
            keyboardType="number-pad"
            autoComplete="off"
            autoCorrect={false}
            textContentType="telephoneNumber"
            disabled={busy}
          />
        )}
      />
      <Controller
        control={control}
        name="message"
        render={({ field, fieldState }) => (
          <TextArea
            ref={field.ref}
            testID="wa-test-message-field"
            label="MESSAGE (OPTIONAL)"
            value={field.value}
            onChange={(text) => {
              clearErrors('message');
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            hint={`Leave it empty to send a short test sentence. Up to ${TEST_MESSAGE_MAX} characters.`}
            minHeight={space.hit * 2}
            disabled={busy}
          />
        )}
      />
      <Button
        testID="wa-test-send"
        label="Send test message"
        loading={busy}
        loadingLabel="Sending…"
        disabled={!connected || !online}
        block
        onPress={send}
        style={{ marginTop: space.sm }}
      />
      {connected && online ? null : (
        <Text testID="wa-test-hint" role="caption" tone="muted" style={{ marginTop: space.sm, textAlign: 'center' }}>
          {connected ? NEEDS_CONNECTION_HINT : CONNECT_FIRST_HINT}
        </Text>
      )}
    </>
  );
}
