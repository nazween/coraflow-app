import React, { useRef, useState } from 'react';
import { StyleSheet, type TextInput } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { completeFirstLoginPassword } from '@/lib/auth';
import { Field } from '@/ui/controls/Field';
import { Button } from '@/ui/primitives/Button';

import { AuthScreen } from '../components/AuthScreen';
import { describeError } from '../components/errors';
import { FormNotice } from '../components/FormNotice';
import { useBlockBack, useMountedRef } from '../components/hooks';
import { useSignOutAction } from '../components/SignOutAction';
import { forcedPasswordSchema, type ForcedPasswordValues } from '../schemas';

/**
 * The forced new password (parity AUTH-08), for a first sign-in or after an admin reset. It cannot be dismissed:
 * there is no back button, the swipe is off (the layout) and the Android back button does nothing. The only way out
 * is "Sign out". The rules are the server's: at least 8 characters, confirmed, and different from the current
 * password. When the server answers, the session moves on by itself (to the forced PIN screen, or into the app).
 */
export function ForcedPasswordScreen() {
  useBlockBack();
  const mounted = useMountedRef();
  const signOutNow = useSignOutAction();
  const newRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [banner, setBanner] = useState<string | null>(null);

  const { control, handleSubmit, setError, clearErrors } = useForm<ForcedPasswordValues>({
    resolver: zodResolver(forcedPasswordSchema),
    defaultValues: { currentPassword: '', password: '', passwordConfirmation: '' },
  });

  const onEdit = () => {
    clearErrors();
    setBanner(null);
  };

  const submit = handleSubmit(async (values) => {
    setBanner(null);
    setBusy(true);
    try {
      await completeFirstLoginPassword({
        currentPassword: values.currentPassword,
        password: values.password,
        passwordConfirmation: values.passwordConfirmation,
      });
    } catch (error) {
      if (!mounted.current) return;
      const view = describeError(error, {
        current_password: 'currentPassword',
        password: 'password',
        password_confirmation: 'passwordConfirmation',
      });
      for (const [name, message] of Object.entries(view.fields)) {
        setError(name as keyof ForcedPasswordValues, { type: 'server', message });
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

  return (
    <AuthScreen
      testID="forced-password-screen"
      title="Choose a new password"
      subtitle="You need a new password before you can use CoraFlow."
      trailing={{ label: 'Sign out', onPress: () => void signOutNow() }}
    >
      <Controller
        control={control}
        name="currentPassword"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="forced-current-password"
            label="Current password"
            value={field.value}
            onChange={(text) => {
              onEdit();
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            secure
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => newRef.current?.focus()}
          />
        )}
      />

      <Controller
        control={control}
        name="password"
        render={({ field, fieldState }) => (
          <Field
            ref={(node) => {
              field.ref(node);
              newRef.current = node;
            }}
            testID="forced-new-password"
            label="New password"
            value={field.value}
            onChange={(text) => {
              onEdit();
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            hint="At least 8 characters, and different from the current one."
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
            testID="forced-confirm-password"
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

      <FormNotice testID="forced-password-banner" text={banner} />

      <Button
        testID="forced-password-submit"
        label="Save new password"
        loading={busy}
        loadingLabel="Saving…"
        block
        onPress={() => void send()}
        style={styles.submit}
      />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  submit: { marginTop: 16 },
});
