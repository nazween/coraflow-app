import React, { useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Banner, Button, Field, Sheet, Text, haptic, toast, useTheme, type SheetProps } from '@/ui';

import { updateEmail } from '../api';
import { emailFormSchema, type EmailFormValues } from '../schemas';
import { describeFailure, fieldMessage } from './format';
import { ensureOnline, useAfterWrite, useMountedRef } from './hooks';

export interface EmailSheetProps {
  visible: boolean;
  /** The saved address, shown as the starting text. */
  current: string | null;
  onClose: () => void;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: SheetProps['opener'];
}

/** The toast after a change: what the portal did with the verification mail. */
export function emailSavedMessage(mailSent: boolean | null): string {
  if (mailSent === true) return 'Email saved. We sent a link to check it.';
  if (mailSent === false) return 'Email saved. We could not send the link: use "Send verification link".';
  return 'Email saved.';
}

/**
 * The e-mail sheet (PROF-02): one field. The portal saves the address, resets its verification and sends the verification mail, so
 * on success the row shows "Unverified" with its "Send verification link" button. A 422 puts its sentence under the field; a 403
 * `full_signin_required` (a token from a PIN sign-in) says the website's sentence.
 */
export function EmailSheet({ visible, current, onClose, opener }: EmailSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} opener={opener} title={current ? 'Change your email' : 'Add your email'} detents={['fit']}>
      {visible ? <EmailForm current={current} onClose={onClose} /> : null}
    </Sheet>
  );
}

function EmailForm({ current, onClose }: { current: string | null; onClose: () => void }) {
  const { space } = useTheme();
  const mounted = useMountedRef();
  const afterWrite = useAfterWrite();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const { control, handleSubmit, setError, clearErrors } = useForm<EmailFormValues>({
    resolver: zodResolver(emailFormSchema),
    // An address is checked when the person leaves the field, then on every change (text-fields.md: validate when it makes sense).
    mode: 'onTouched',
    defaultValues: { email: current ?? '' },
  });

  const submit = handleSubmit(async (values) => {
    if (busy) return;
    setNotice(null);
    if (!ensureOnline()) return;
    setBusy(true);
    try {
      const outcome = await updateEmail(values.email);
      haptic('success');
      toast({ message: emailSavedMessage(outcome.verificationEmailSent) });
      void afterWrite();
      onClose();
    } catch (error) {
      if (!mounted.current) return;
      const message = fieldMessage(error, 'email');
      if (message) setError('email', { type: 'server', message });
      else setNotice(describeFailure(error));
    } finally {
      if (mounted.current) setBusy(false);
    }
  });

  return (
    <View testID="email-form" style={{ gap: space.md, paddingBottom: space.lg }}>
      <Text role="body" tone="muted">
        We’ll send a link to this address to check it is yours.
      </Text>
      <Controller
        control={control}
        name="email"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="email-field"
            label="Email address"
            value={field.value}
            onChange={(text) => {
              clearErrors();
              setNotice(null);
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
            autoFocus
          />
        )}
      />
      {notice ? <Banner testID="email-notice" tone="danger" title={notice} /> : null}
      <Button testID="email-save" label="Save email" block loading={busy} onPress={() => void submit()} />
    </View>
  );
}
