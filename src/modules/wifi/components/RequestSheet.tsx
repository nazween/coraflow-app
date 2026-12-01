import React, { useEffect, useRef, useState } from 'react';
import { Pressable } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { NEEDS_CONNECTION_MESSAGE, requireOnline, useIsOnline } from '@/lib/net';
import { Button, Sheet, TextArea, errorSentence, haptic, toast, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import { requestDevice } from '../api';
import { MAX_REASON_LENGTH, MIN_REASON_LENGTH } from '../constants';
import { waitText } from '../format';
import { MESSAGE_REASON_SHORT, requestFormSchema, type RequestAnswer, type RequestFormValues } from '../schemas';

export interface RequestSheetProps {
  visible: boolean;
  /** Devices the code has now, and the most it can have: "You have 2 of up to 5." */
  limit: number;
  max: number;
  /** The row that opened the sheet; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  /** The person closed the sheet without sending. */
  onClose: () => void;
  /** The server took the request. The screen closes the sheet, says so and reads the state again. */
  onSent: (answer: RequestAnswer | null) => void;
  /** The server refused for a reason the screen may not know (a request is already pending, no room left): read the state again. */
  onRefused: () => void;
}

/**
 * The sheet that asks IT for another device: one multi-line field with a visible label (not only a placeholder), a hint, and
 * "Send request", which stays grey until the reason has 5 characters. It needs a connection. The form lives inside the sheet's
 * own children, because the sheet is drawn by the host at the root of the app and a form provider in the screen would not reach it.
 */
export function RequestSheet({ visible, limit, max, opener, onClose, onSent, onRefused }: RequestSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Request another device"
      subtitle={`IT reviews every request. You have ${limit} of up to ${max}.`}
      opener={opener}
    >
      <RequestForm onSent={onSent} onRefused={onRefused} />
    </Sheet>
  );
}

function RequestForm({ onSent, onRefused }: Pick<RequestSheetProps, 'onSent' | 'onRefused'>) {
  const online = useIsOnline();
  const { space } = useTheme();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { control, handleSubmit, setError, clearErrors } = useForm<RequestFormValues>({
    resolver: zodResolver(requestFormSchema),
    defaultValues: { reason: '' },
  });
  const typed = useWatch({ control, name: 'reason' });
  const ready = typed.trim().length >= MIN_REASON_LENGTH;

  const save = handleSubmit(async ({ reason }) => {
    try {
      onSent(await requestDevice(reason));
    } catch (error) {
      if (isApiError(error) && error.isValidation() && error.fieldError('reason')) {
        setError('reason', { type: 'server', message: error.fieldError('reason') });
        return;
      }
      haptic('error');
      if (isApiError(error) && error.status === 429) {
        toast({
          message: error.retryAfter ? `Too many requests. Try again in ${waitText(error.retryAfter)}.` : errorSentence(error as ErrorLike),
          tone: 'danger',
        });
        return;
      }
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
      // A 422 without a field (a request is pending already, or the code has the most devices) or a 404: the screen's picture is old.
      if (isApiError(error) && (error.isValidation() || error.isNotFound() || error.isConflict())) onRefused();
    }
  });

  /** One request at a time: a second press while the first is out sends nothing. */
  const run = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await save();
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const send = () => {
    requireOnline(() => void run(), { toast });
  };

  return (
    <>
      <Controller
        control={control}
        name="reason"
        render={({ field, fieldState }) => (
          <TextArea
            ref={field.ref}
            testID="wifi-reason"
            label="Why do you need it?"
            value={field.value}
            onChange={(text) => {
              clearErrors('reason');
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            placeholder="For example: I use a phone and a tablet for work"
            hint={`At least ${MIN_REASON_LENGTH} characters.`}
            error={fieldState.error?.message}
            maxLength={MAX_REASON_LENGTH}
            autoCapitalize="sentences"
          />
        )}
      />
      {/* A press on the grey button still answers, as in the mockup: offline it says so, and with too little written it names the rule. */}
      <Pressable
        accessible={false}
        disabled={ready && online}
        onPress={() => {
          haptic('error');
          if (!online) toast({ message: NEEDS_CONNECTION_MESSAGE, tone: 'info' });
          else setError('reason', { type: 'validate', message: MESSAGE_REASON_SHORT });
        }}
        style={{ marginTop: space.md }}
      >
        <Button
          testID="wifi-send-request"
          label="Send request"
          loading={busy}
          loadingLabel="Sending…"
          disabled={!ready || !online}
          block
          onPress={send}
        />
      </Pressable>
    </>
  );
}
