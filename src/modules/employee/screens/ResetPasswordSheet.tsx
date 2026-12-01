import React, { useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Banner, Button, Field, LinkButton, Segmented, Sheet, Switch, Text, toast, useSheet, useTheme } from '@/ui';

import { resetEmployeePassword } from '../api';
import { useBlockScreenCapture } from '../hooks';
import { resetPasswordFormSchema, type ResetPasswordFormValues } from '../schemas';

export interface ResetPasswordTarget {
  id: number;
  name: string;
}

export interface ResetPasswordSheetProps {
  visible: boolean;
  onClose: () => void;
  employee: ResetPasswordTarget;
  /** The control that opened the sheet; focus returns to it. */
  opener?: React.RefObject<unknown> | null;
}

/**
 * "Reset password" as a sheet. Everyone who holds `employee.hr` can set the website's default password (which the person
 * must change at their next sign-in). Only the `sysadmin` account (`employee.password_custom`) also sees a custom password
 * and the "Ask them to change it at next sign-in" switch. The success message never shows a password, and neither does the
 * server's answer (decision D1).
 */
export function ResetPasswordSheet({ visible, onClose, employee, opener }: ResetPasswordSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Reset password" subtitle={employee.name} opener={opener} detents={['fit', 'large']}>
      <ResetPasswordForm employee={employee} />
    </Sheet>
  );
}

const MODES = [
  { value: 'default', label: 'Default password' },
  { value: 'custom', label: 'Custom password' },
];

function ResetPasswordForm({ employee }: { employee: ResetPasswordTarget }) {
  useBlockScreenCapture();
  const { space } = useTheme();
  const sheet = useSheet();
  const custom = useCan('employee.password_custom');
  const online = useIsOnline();
  const [banner, setBanner] = useState<string | null>(null);

  const { control, handleSubmit, setError, formState } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { mode: 'default', new_password: '', new_password_confirmation: '', force_change: true },
  });
  const mode = useWatch({ control, name: 'mode' });
  const force = useWatch({ control, name: 'force_change' });

  const submit = handleSubmit(async (values) => {
    setBanner(null);
    try {
      const answer = await resetEmployeePassword(employee.id, {
        mode: custom ? values.mode : 'default',
        new_password: values.new_password,
        new_password_confirmation: values.new_password_confirmation,
        // Only a person who may choose sends the choice; everyone else gets the server's default.
        force_change: custom ? values.force_change : undefined,
      });
      toast({
        message: answer.force_change ? 'Password reset. They will choose a new one at their next sign-in.' : 'Password reset.',
        tone: 'success',
      });
      sheet.dismiss();
    } catch (error) {
      if (isApiError(error)) {
        for (const [name, messages] of Object.entries(error.fields)) {
          if (name === 'new_password' || name === 'new_password_confirmation') {
            if (messages[0]) setError(name, { type: 'server', message: messages[0] });
          }
        }
        setBanner(error.message);
      } else {
        setBanner("Couldn't reset the password. Check your connection and try again.");
      }
    }
  });

  return (
    <View testID="reset-password-form" style={{ gap: space.md, paddingBottom: space.md }}>
      {custom ? (
        <Controller
          control={control}
          name="mode"
          render={({ field }) => (
            <Segmented
              testID="reset-mode"
              accessibilityLabel="Password type"
              options={MODES}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      ) : null}

      {mode === 'custom' && custom ? (
        <>
          <Controller
            control={control}
            name="new_password"
            render={({ field, fieldState }) => (
              <Field
                ref={field.ref}
                testID="reset-new-password"
                label="New password"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                hint="At least 8 characters."
                secure
                autoComplete="off"
                textContentType="none"
              />
            )}
          />
          <Controller
            control={control}
            name="new_password_confirmation"
            render={({ field, fieldState }) => (
              <Field
                ref={field.ref}
                testID="reset-confirm-password"
                label="Confirm new password"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                secure
                autoComplete="off"
                textContentType="none"
              />
            )}
          />
        </>
      ) : (
        <Text role="callout" tone="muted" testID="reset-default-text">
          {`This sets the standard starting password for ${employee.name}. ${
            force ? 'They will be asked to choose a new one the next time they sign in.' : 'They can keep it.'
          }`}
        </Text>
      )}

      {custom ? (
        <Controller
          control={control}
          name="force_change"
          render={({ field }) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingVertical: space.sm }}>
              <Text role="callout" style={{ flex: 1 }}>
                Ask them to change it at next sign-in
              </Text>
              <Switch
                testID="reset-force-change"
                accessibilityLabel="Ask them to change it at next sign-in"
                value={field.value}
                onChange={field.onChange}
              />
            </View>
          )}
        />
      ) : null}

      {banner ? <Banner tone="danger" title={banner} testID="reset-banner" /> : null}
      {!online ? (
        <Text role="caption" tone="muted" testID="reset-offline">
          You&apos;re offline. Connect to reset the password.
        </Text>
      ) : null}
      <Button
        testID="reset-submit"
        label="Reset password"
        loading={formState.isSubmitting}
        loadingLabel="Resetting"
        disabled={!online}
        onPress={() => void submit()}
        block
      />
      <LinkButton label="Cancel" onPress={() => sheet.dismiss()} />
    </View>
  );
}
