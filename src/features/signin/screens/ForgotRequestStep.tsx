import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Field } from '@/ui/controls/Field';
import { Segmented } from '@/ui/controls/Segmented';
import { Text } from '@/ui/primitives/Text';
import { Button } from '@/ui/primitives/Button';

import { describeError } from '../components/errors';
import { FormNotice } from '../components/FormNotice';
import { useMountedRef } from '../components/hooks';
import { requestResetCode } from '../recovery';
import { cleanStaffId, recoveryRequestSchema, type RecoveryChannel, type RecoveryRequestValues } from '../schemas';

const CHANNEL_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
] as const;

export interface ForgotRequestStepProps {
  initial: { staffId: string; channel: RecoveryChannel };
  /** A sentence to show above the form (for example "start again": the reset link expired). */
  notice?: string | null;
  /** The code was asked for. `message` is the same sentence whether or not the staff id exists. */
  onSent: (result: { staffId: string; channel: RecoveryChannel; message: string }) => void;
}

/** Step 1 of the forgot-password flow: the staff id, where to send the code, and "Send code". */
export function ForgotRequestStep({ initial, notice, onSent }: ForgotRequestStepProps) {
  const mounted = useMountedRef();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [banner, setBanner] = useState<string | null>(null);

  const { control, handleSubmit, setError, clearErrors } = useForm<RecoveryRequestValues>({
    resolver: zodResolver(recoveryRequestSchema),
    defaultValues: initial,
  });

  const submit = handleSubmit(async (values) => {
    setBanner(null);
    setBusy(true);
    try {
      const sent = await requestResetCode(values);
      // The answer is the same for every id, so moving on never tells the person whether the id exists.
      if (mounted.current) onSent({ staffId: values.staffId, channel: values.channel, message: sent.message });
    } catch (error) {
      if (!mounted.current) return;
      const view = describeError(error, { user_id: 'staffId', channel: 'channel' });
      for (const [name, message] of Object.entries(view.fields)) {
        setError(name as keyof RecoveryRequestValues, { type: 'server', message });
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
    <View>
      <FormNotice testID="forgot-notice" tone="info" text={notice} style={styles.notice} />

      <Controller
        control={control}
        name="staffId"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="forgot-staff-id"
            label="Staff ID"
            value={field.value}
            onChange={(text) => {
              clearErrors();
              setBanner(null);
              field.onChange(text.toUpperCase());
            }}
            onBlur={() => {
              field.onChange(cleanStaffId(field.value));
              field.onBlur();
            }}
            error={fieldState.error?.message}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="send"
            onSubmitEditing={() => void send()}
          />
        )}
      />

      <Text role="caption" tone="muted" style={styles.channelLabel} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        Send the code by
      </Text>
      <Controller
        control={control}
        name="channel"
        render={({ field }) => (
          <Segmented
            testID="forgot-channel"
            accessibilityLabel="Send the code by"
            options={CHANNEL_OPTIONS}
            value={field.value}
            onChange={(value) => field.onChange(value as RecoveryChannel)}
          />
        )}
      />

      <FormNotice testID="forgot-banner" text={banner} style={styles.banner} />

      <Button
        testID="forgot-send"
        label="Send code"
        loading={busy}
        loadingLabel="Sending…"
        block
        onPress={() => void send()}
        style={styles.send}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { marginBottom: 12 },
  channelLabel: { marginHorizontal: 4, marginBottom: 8, letterSpacing: 0.65, textTransform: 'uppercase' },
  banner: { marginTop: 12 },
  send: { marginTop: 20 },
});
