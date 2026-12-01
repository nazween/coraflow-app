import React, { useRef, useState } from 'react';
import { StyleSheet, View, type TextInput } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { Field } from '@/ui/controls/Field';
import { Button } from '@/ui/primitives/Button';

import { describeError } from '../components/errors';
import { FormNotice } from '../components/FormNotice';
import { useMountedRef } from '../components/hooks';
import { resetPassword } from '../recovery';
import { MESSAGE_RECOVERY_PASSWORD, recoveryPasswordSchema, type RecoveryPasswordValues } from '../schemas';

export interface ForgotPasswordStepProps {
  resetTicket: string;
  /** The ticket expired or was already used (the server answered 422 on `reset_ticket`): ask for a new code. */
  onTicketRefused: (message: string) => void;
}

/**
 * Step 3 of the forgot-password flow: the new password and its confirmation. The server checks the ticket and
 * signs this phone in (the auth core's acceptLogin, method "otp_reset"), so there is nothing to navigate to: the
 * session changes and the shell moves on.
 */
export function ForgotPasswordStep({ resetTicket, onTicketRefused }: ForgotPasswordStepProps) {
  const mounted = useMountedRef();
  const confirmRef = useRef<TextInput>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [banner, setBanner] = useState<string | null>(null);

  const { control, handleSubmit, setError, clearErrors } = useForm<RecoveryPasswordValues>({
    resolver: zodResolver(recoveryPasswordSchema),
    defaultValues: { password: '', passwordConfirmation: '' },
  });

  const submit = handleSubmit(async (values) => {
    setBanner(null);
    setBusy(true);
    try {
      await resetPassword({ resetTicket, password: values.password, passwordConfirmation: values.passwordConfirmation });
    } catch (error) {
      if (!mounted.current) return;
      if (isApiError(error) && error.status === 422 && error.fields.reset_ticket) {
        onTicketRefused(error.fields.reset_ticket[0]);
        return;
      }
      const view = describeError(error, { password: 'password', password_confirmation: 'passwordConfirmation' });
      for (const [name, message] of Object.entries(view.fields)) {
        setError(name as keyof RecoveryPasswordValues, { type: 'server', message });
      }
      setBanner(view.banner);
    } finally {
      if (mounted.current) setBusy(false);
    }
  });

  /** Every way to send (button and Return key) goes through here, so a second press while busy sends nothing. */
  const send = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await submit();
    } finally {
      busyRef.current = false;
    }
  };

  const onEdit = () => {
    clearErrors();
    setBanner(null);
  };

  return (
    <View>
      <Controller
        control={control}
        name="password"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="forgot-password"
            label="New password"
            value={field.value}
            onChange={(text) => {
              onEdit();
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            hint={MESSAGE_RECOVERY_PASSWORD}
            secure
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmRef.current?.focus()}
          />
        )}
      />

      <Controller
        control={control}
        name="passwordConfirmation"
        render={({ field, fieldState }) => (
          <Field
            ref={(node) => {
              field.ref(node);
              confirmRef.current = node;
            }}
            testID="forgot-password-confirmation"
            label="Confirm new password"
            value={field.value}
            onChange={(text) => {
              onEdit();
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            secure
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => void send()}
          />
        )}
      />

      <FormNotice testID="forgot-password-banner" text={banner} />

      <Button
        testID="forgot-reset"
        label="Set password and sign in"
        loading={busy}
        loadingLabel="Signing in…"
        block
        onPress={() => void send()}
        style={styles.submit}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  submit: { marginTop: 16 },
});
