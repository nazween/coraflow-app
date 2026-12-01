import React, { useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { isApiError } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import { Button, Field, errorSentence, haptic, toast, type ErrorLike } from '@/ui';

export interface OneFieldFormProps {
  /** The caps label above the field. */
  label: string;
  /** What the field holds when the form opens. */
  initial?: string;
  /** The words on the button ("Start round", "Save title"). */
  submitLabel: string;
  /** The rule of the text: trimmed, required, at most so long. The messages are shown under the field. */
  rule: z.ZodString;
  /** The name of the field in the server's 422 `fields`, so its message lands under the input. */
  serverField: string;
  /** Sends the trimmed text. Throws what the API client throws. */
  onSubmit: (value: string) => Promise<void>;
  /** A refusal the form does not know how to show itself (404 and the like) goes here before the generic toast; return true when handled. */
  onRefused?: (error: unknown) => boolean;
  /** The button stays grey until the text differs from `initial` (a rename). */
  requireChange?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  testID?: string;
}

/**
 * One text field and one button: the whole form of a new round, a new department link, a rename and the title of a round.
 * It needs a connection (the button is grey offline), sends one request at a time, shows the server's 422 sentence under
 * the field, and turns every other refusal into a toast. react-hook-form keeps the value and zod holds the rule.
 *
 * The form lives inside its own children, so it also works inside a Sheet, which the host draws at the root of the app
 * (a form provider placed in the screen would not reach it).
 */
export function OneFieldForm({
  label,
  initial = '',
  submitLabel,
  rule,
  serverField,
  onSubmit,
  onRefused,
  requireChange = false,
  autoCapitalize = 'sentences',
  testID = 'one-field-form',
}: OneFieldFormProps) {
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const schema = useMemo(() => z.object({ value: rule }), [rule]);
  const { control, handleSubmit, setError, clearErrors, reset } = useForm<{ value: string }>({
    resolver: zodResolver(schema),
    defaultValues: { value: initial },
  });

  // A title that the server changed under the form (a notice, a refetch) replaces the text only while nobody is editing it.
  const lastInitial = useRef(initial);
  const typed = useWatch({ control, name: 'value' });
  useEffect(() => {
    if (lastInitial.current !== initial) {
      if (typed === lastInitial.current) reset({ value: initial });
      lastInitial.current = initial;
    }
  }, [initial, typed, reset]);

  const unchanged = requireChange && typed.trim() === initial.trim();

  const save = handleSubmit(async ({ value }) => {
    try {
      await onSubmit(value);
    } catch (error) {
      if (isApiError(error) && error.isValidation() && error.fieldError(serverField)) {
        setError('value', { type: 'server', message: error.fieldError(serverField) });
        return;
      }
      if (onRefused?.(error)) return;
      haptic('error');
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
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

  /** Every way to send (the button and the Return key) asks for the connection at the moment of the press. */
  const send = () => {
    requireOnline(() => void run(), { toast });
  };

  return (
    <>
      <Controller
        control={control}
        name="value"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID={`${testID}-field`}
            label={label}
            value={field.value}
            onChange={(text) => {
              clearErrors('value');
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            autoCapitalize={autoCapitalize}
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={send}
          />
        )}
      />
      <Button
        testID={`${testID}-submit`}
        label={submitLabel}
        loading={busy}
        loadingLabel="Saving…"
        disabled={!online || unchanged}
        block
        onPress={send}
      />
    </>
  );
}
