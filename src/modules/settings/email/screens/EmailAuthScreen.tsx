import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { requireOnline, useIsOnline } from '@/lib/net';
import { Button, Field, Group, Section, Segmented, Text, haptic, toast, useTheme } from '@/ui';

import { AccessGate, Frame, QueryBody } from '../../notifications/components/Frame';
import { applyServerFields } from '../../notifications/formErrors';
import { failureSentence, useSaveGuard } from '../../notifications/hooks';
import { isRateLimited, saveMailSettings, sendTestEmail } from '../api';
import { storeMailSettings, useMailSettings } from '../hooks';
import {
  PASSWORD_EMPTY_PLACEHOLDER,
  PASSWORD_SAVED_PLACEHOLDER,
  mailBody,
  mailFormSchema,
  mailToForm,
  type MailFormValues,
} from '../schemas';

/** The capability of this screen: role exactly Admin on the server (a Super Admin may open Notifications but not this). */
export const EMAIL_AUTH_CAP = 'settings.email_auth';

export const WAIT_BEFORE_ANOTHER_EMAIL = 'Wait a minute before sending another test email.';

const EMPTY: MailFormValues = {
  smtp_host: '',
  smtp_port: '',
  smtp_encryption: 'tls',
  smtp_username: '',
  smtp_password: '',
  from_email: '',
  from_name: '',
};

/** The inputs of the form that can show a server message. (The encryption is a choice of three, so it cannot be wrong.) */
const FORM_FIELDS = ['smtp_host', 'smtp_port', 'smtp_username', 'smtp_password', 'from_email', 'from_name'];

const ENCRYPTION_OPTIONS = [
  { value: 'tls', label: 'TLS' },
  { value: 'ssl', label: 'SSL' },
  { value: 'none', label: 'None' },
] as const;

/**
 * Email authentication (SET-10 and SET-11): the mail server the portal sends its email through. Host, port, encryption (TLS,
 * SSL or none), username, password, from address and from name, as one form with "Save" in the bar.
 *
 * The password is write-only: the field is empty when the screen opens, and when one is saved its placeholder says "Saved ·
 * type to replace". Leaving it empty keeps the saved one. "Send test email" sends ONE email, to the signed-in person's own
 * address, through the SAVED settings, so it waits for a save when the form has unsaved changes. Needs `settings.email_auth`
 * and a connection.
 */
export function EmailAuthScreen() {
  return (
    <AccessGate title="Email authentication" cap={EMAIL_AUTH_CAP}>
      <EmailAuthBody />
    </AccessGate>
  );
}

function EmailAuthBody() {
  const query = useMailSettings();
  const client = useQueryClient();
  const online = useIsOnline();
  const { space } = useTheme();
  const guard = useSaveGuard();
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const testingRef = useRef(false);

  const serverValues = useMemo(() => (query.data ? mailToForm(query.data) : undefined), [query.data]);
  const form = useForm<MailFormValues>({
    resolver: zodResolver(mailFormSchema),
    defaultValues: EMPTY,
    values: serverValues,
    // What the person has typed stays when the server's copy is refreshed under them (a pull to refresh, a notice).
    resetOptions: { keepDirtyValues: true },
  });
  const { control, handleSubmit, reset, formState } = form;
  const dirty = formState.isDirty;

  const submit = handleSubmit(async (values) => {
    if (!guard.enter()) return;
    setSaving(true);
    try {
      const saved = await saveMailSettings(mailBody(values));
      storeMailSettings(client, saved);
      // Not keeping what was typed: the password field must come back empty (resetOptions would otherwise keep it).
      reset(mailToForm(saved), { keepDirtyValues: false });
      haptic('success');
      toast({ message: 'Email settings saved' });
    } catch (error) {
      if (!applyServerFields(form, error, FORM_FIELDS)) {
        haptic('error');
        toast({ message: failureSentence(error), tone: 'danger' });
      }
    } finally {
      guard.leave();
      setSaving(false);
    }
  });

  /** One test email per tap: a second tap while the first is out sends nothing. */
  const runTest = async () => {
    if (testingRef.current) return;
    testingRef.current = true;
    setTesting(true);
    try {
      const answer = await sendTestEmail();
      if (answer.ok) {
        haptic('success');
        toast({ message: 'Test email sent to your own address' });
      } else {
        haptic('error');
        toast({ message: answer.message || 'The test email was not sent.', tone: 'danger' });
      }
    } catch (error) {
      haptic('error');
      const message = isRateLimited(error) ? WAIT_BEFORE_ANOTHER_EMAIL : failureSentence(error);
      toast({ message, tone: 'danger' });
    } finally {
      testingRef.current = false;
      setTesting(false);
    }
  };

  const sendTest = () => {
    if (dirty) return;
    requireOnline(() => void runTest(), { toast });
  };

  const locked = !online || saving;
  const passwordSaved = query.data?.password_configured ?? false;

  return (
    <Frame
      testID="email-auth-screen"
      title="Email authentication"
      onRefresh={() => query.refetch()}
      trailing={query.data ? { label: 'Save', testID: 'mail-save', disabled: locked, onPress: () => void submit() } : undefined}
    >
      <QueryBody query={query} title="the email settings" rows={5}>
        {() => (
          <>
            <Group footer="The mail server the portal sends its email through. A change here applies to everyone.">
              <Controller
                control={control}
                name="smtp_host"
                render={({ field, fieldState }) => (
                  <Field
                    ref={field.ref}
                    testID="mail-host"
                    label="SMTP HOST"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="next"
                    disabled={locked}
                    style={{ marginBottom: space.xs }}
                  />
                )}
              />
              <Controller
                control={control}
                name="smtp_port"
                render={({ field, fieldState }) => (
                  <Field
                    ref={field.ref}
                    testID="mail-port"
                    label="PORT"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    keyboardType="number-pad"
                    returnKeyType="next"
                    disabled={locked}
                    style={{ marginBottom: space.xs }}
                  />
                )}
              />
              <Controller
                control={control}
                name="smtp_encryption"
                render={({ field }) => (
                  <Section title="ENCRYPTION" variant="small" style={{ marginBottom: space.lg }}>
                    <Segmented
                      testID="mail-encryption"
                      accessibilityLabel="Encryption"
                      options={ENCRYPTION_OPTIONS}
                      value={field.value}
                      onChange={(value) => field.onChange(value)}
                      disabled={locked}
                    />
                  </Section>
                )}
              />
              <Controller
                control={control}
                name="smtp_username"
                render={({ field, fieldState }) => (
                  <Field
                    ref={field.ref}
                    testID="mail-username"
                    label="USERNAME"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    returnKeyType="next"
                    disabled={locked}
                    style={{ marginBottom: space.xs }}
                  />
                )}
              />
              <Controller
                control={control}
                name="smtp_password"
                render={({ field, fieldState }) => (
                  <Field
                    ref={field.ref}
                    testID="mail-password"
                    label="PASSWORD"
                    secure
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    placeholder={passwordSaved ? PASSWORD_SAVED_PLACEHOLDER : PASSWORD_EMPTY_PLACEHOLDER}
                    hint="Never shown again. Leave it empty to keep the saved password."
                    autoComplete="off"
                    returnKeyType="next"
                    disabled={locked}
                    style={{ marginBottom: space.xs }}
                  />
                )}
              />
              <Controller
                control={control}
                name="from_email"
                render={({ field, fieldState }) => (
                  <Field
                    ref={field.ref}
                    testID="mail-from-email"
                    label="FROM ADDRESS"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="emailAddress"
                    returnKeyType="next"
                    disabled={locked}
                    style={{ marginBottom: space.xs }}
                  />
                )}
              />
              <Controller
                control={control}
                name="from_name"
                render={({ field, fieldState }) => (
                  <Field
                    ref={field.ref}
                    testID="mail-from-name"
                    label="FROM NAME"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    autoCapitalize="words"
                    returnKeyType="done"
                    onSubmitEditing={() => void submit()}
                    disabled={locked}
                  />
                )}
              />
            </Group>

            <Group>
              <Section title="TEST" variant="small">
                <Button
                  testID="mail-test"
                  label="Send test email"
                  variant="secondary"
                  icon="mail"
                  block
                  loading={testing}
                  loadingLabel="Sending…"
                  disabled={!online || saving || dirty}
                  onPress={sendTest}
                />
                <Text testID="mail-test-hint" role="caption" tone="muted" style={{ marginTop: space.sm, marginHorizontal: space.xs }}>
                  {dirty
                    ? 'Save your changes first. The test email uses the saved settings.'
                    : 'The test email goes to your own address, so nobody else receives it.'}
                </Text>
              </Section>
            </Group>
          </>
        )}
      </QueryBody>
    </Frame>
  );
}
