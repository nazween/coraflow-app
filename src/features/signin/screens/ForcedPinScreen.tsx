import React, { useRef, useState } from 'react';
import { StyleSheet, type TextInput } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { chooseNewPin } from '@/lib/auth';
import { Field } from '@/ui/controls/Field';
import { Button } from '@/ui/primitives/Button';

import { AuthScreen } from '../components/AuthScreen';
import { describeError } from '../components/errors';
import { FormNotice } from '../components/FormNotice';
import { useBlockBack, useMountedRef } from '../components/hooks';
import { useSignOutAction } from '../components/SignOutAction';
import { PIN_MAX_LENGTH, forcedPinSchema, type ForcedPinValues } from '../schemas';

const digitsOnly = (text: string) => text.replace(/\D/g, '').slice(0, PIN_MAX_LENGTH);

/**
 * The forced new PIN (parity AUTH-09), after the PIN was locked by wrong tries or reset by an administrator. Like the
 * forced password it cannot be dismissed and offers "Sign out". The rules are the server's: 6 to 8 digits, not all the
 * same digit, not a run such as 123456 (a PIN that is the person's birth date is refused by the server, under the PIN
 * field). If the server wants a recent full sign-in first (403 recent_auth_required), a password field appears and
 * the person sends again.
 */
export function ForcedPinScreen() {
  useBlockBack();
  const mounted = useMountedRef();
  const signOutNow = useSignOutAction();
  const confirmRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);

  const { control, handleSubmit, setError, clearErrors } = useForm<ForcedPinValues>({
    resolver: zodResolver(forcedPinSchema),
    defaultValues: { pin: '', pinConfirmation: '', currentPassword: '' },
  });

  const onEdit = () => {
    clearErrors();
    setBanner(null);
  };

  const submit = handleSubmit(async (values) => {
    setBanner(null);
    const password = values.currentPassword ?? '';
    if (needsPassword && password === '') {
      setError('currentPassword', { type: 'client', message: 'Enter your password.' });
      return;
    }
    setBusy(true);
    try {
      await chooseNewPin({
        pin: values.pin,
        pinConfirmation: values.pinConfirmation,
        ...(needsPassword ? { currentPassword: password } : {}),
      });
    } catch (error) {
      if (!mounted.current) return;
      if (isApiError(error) && error.status === 403 && error.reason === 'recent_auth_required') {
        setNeedsPassword(true);
        setBanner('For your security, enter your password to finish.');
        return;
      }
      const view = describeError(error, {
        pin: 'pin',
        pin_confirmation: 'pinConfirmation',
        current_password: 'currentPassword',
      });
      for (const [name, message] of Object.entries(view.fields)) {
        setError(name as keyof ForcedPinValues, { type: 'server', message });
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
      testID="forced-pin-screen"
      title="Choose a new PIN"
      subtitle="Your PIN was reset or locked. Choose a new one to sign in faster on this phone."
      trailing={{ label: 'Sign out', onPress: () => void signOutNow() }}
    >
      <Controller
        control={control}
        name="pin"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="forced-pin"
            label="New PIN"
            value={field.value}
            onChange={(text) => {
              onEdit();
              field.onChange(digitsOnly(text));
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            hint="6 to 8 digits. Not all the same, and not a run like 123456."
            secure
            keyboardType="number-pad"
            inputMode="numeric"
            maxLength={PIN_MAX_LENGTH}
            autoComplete="off"
            textContentType="none"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmRef.current?.focus()}
          />
        )}
      />

      <Controller
        control={control}
        name="pinConfirmation"
        render={({ field, fieldState }) => (
          <Field
            ref={(node) => {
              field.ref(node);
              confirmRef.current = node;
            }}
            testID="forced-pin-confirmation"
            label="Confirm new PIN"
            value={field.value}
            onChange={(text) => {
              onEdit();
              field.onChange(digitsOnly(text));
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            secure
            keyboardType="number-pad"
            inputMode="numeric"
            maxLength={PIN_MAX_LENGTH}
            autoComplete="off"
            textContentType="none"
            returnKeyType={needsPassword ? 'next' : 'go'}
            submitBehavior="submit"
            onSubmitEditing={() => (needsPassword ? passwordRef.current?.focus() : void send())}
          />
        )}
      />

      {needsPassword ? (
        <Controller
          control={control}
          name="currentPassword"
          render={({ field, fieldState }) => (
            <Field
              ref={(node) => {
                field.ref(node);
                passwordRef.current = node;
              }}
              testID="forced-pin-password"
              label="Your password"
              value={field.value ?? ''}
              onChange={(text) => {
                onEdit();
                field.onChange(text);
              }}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              secure
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void send()}
            />
          )}
        />
      ) : null}

      <FormNotice testID="forced-pin-banner" text={banner} />

      <Button
        testID="forced-pin-submit"
        label="Save new PIN"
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
