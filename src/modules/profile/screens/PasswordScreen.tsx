import React, { useRef, useState } from 'react';
import { View, type TextInput } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { router } from 'expo-router';

import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { Banner, Button, Field, Group, NavBar, Screen, haptic, toast, useTheme } from '@/ui';

import { changePassword } from '../api';
import { FormScroll } from '../components/FormScroll';
import { describeFailure, fieldMessage } from '../components/format';
import { ensureOnline, useAfterWrite, useMountedRef } from '../components/hooks';
import { PASSWORD_RULE_LINE, passwordFormSchema, type PasswordFormValues } from '../schemas';

/** What each field of the server's 422 is called here. */
const FIELD_NAMES = {
  current_password: 'currentPassword',
  password: 'password',
  password_confirmation: 'passwordConfirmation',
} as const;

/** Back to where the screen was opened from; with nothing under it (a link from the website), to the Me tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/me' as never);
}

/**
 * Change password (PROF-07): the current password, the new one and the new one again, each a secure field with a reveal button. The
 * rule is said under the new password: at least 8 characters, different from the current one (decision D7). The server's 422
 * sentences land under their fields; a 429 (five wrong tries in 15 minutes, shared with the website) shows the wait. On success
 * a toast says so and the screen goes back. The person's other CoraFlow phones are signed out by the portal; this one keeps working.
 *
 * It needs a connection: offline, the button is dimmed and a banner says why.
 */
export function PasswordScreen() {
  const online = useIsOnline();
  const { space } = useTheme();
  const mounted = useMountedRef();
  const afterWrite = useAfterWrite();
  const newRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const { control, handleSubmit, setError, clearErrors } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordFormSchema),
    mode: 'onTouched',
    defaultValues: { currentPassword: '', password: '', passwordConfirmation: '' },
  });

  const edited = () => {
    clearErrors();
    setNotice(null);
  };

  const submit = handleSubmit(async (values) => {
    setNotice(null);
    if (!ensureOnline()) return;
    setBusy(true);
    try {
      await changePassword(values);
      haptic('success');
      toast({ message: 'Password changed' });
      void afterWrite();
      leave();
    } catch (error) {
      if (!mounted.current) return;
      let placed = false;
      if (isApiError(error)) {
        for (const [serverName, formName] of Object.entries(FIELD_NAMES)) {
          const message = fieldMessage(error, serverName);
          if (message) {
            setError(formName, { type: 'server', message });
            placed = true;
          }
        }
      }
      // A 429 and anything without a field message: the sentence goes in a banner above the button.
      if (!placed) setNotice(describeFailure(error));
    } finally {
      if (mounted.current) setBusy(false);
    }
  });

  /** Every way to send (the button and the Return key) goes through here, so a second press while a save is out sends nothing. */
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
    <Screen
      testID="password-screen"
      scroll="list"
      navBar={<NavBar title="Password" largeTitle subtitle="Change the password you sign in with" leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}
    >
      <FormScroll>
        <Group>
          {online ? null : (
            <View style={{ marginBottom: space.md }}>
              <Banner testID="password-offline" tone="warn" icon="cloud-off" title="Offline · changing your password needs a connection" />
            </View>
          )}

          <Controller
            control={control}
            name="currentPassword"
            render={({ field, fieldState }) => (
              <Field
                ref={field.ref}
                testID="current-password"
                label="Current password"
                value={field.value}
                onChange={(text) => {
                  edited();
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
                testID="new-password"
                label="New password"
                value={field.value}
                onChange={(text) => {
                  edited();
                  field.onChange(text);
                }}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                secure
                hint={PASSWORD_RULE_LINE}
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
                testID="confirm-password"
                label="Confirm new password"
                value={field.value}
                onChange={(text) => {
                  edited();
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

          {notice ? (
            <View style={{ marginBottom: space.md }}>
              <Banner testID="password-notice" tone="danger" title={notice} />
            </View>
          ) : null}

          <Button
            testID="password-save"
            label="Save new password"
            block
            loading={busy}
            loadingLabel="Saving…"
            disabled={!online}
            onPress={() => void send()}
          />
        </Group>
      </FormScroll>
    </Screen>
  );
}
