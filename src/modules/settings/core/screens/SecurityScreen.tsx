import React, { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { useIsOnline } from '@/lib/net';
import { Card, Group, Section, haptic, toast } from '@/ui';

import { saveSecurity } from '../api';
import { AccessGate, Frame, QueryBody } from '../components/Frame';
import { NumberFormField, megabytes, type NumberFieldDef } from '../components/NumberFormField';
import { SwitchRow } from '../components/SwitchRow';
import { applyServerFields } from '../formErrors';
import { failureSentence, refreshOverview, storeBlock, useSaveGuard, useSecurity, useSettingsClient, writeBlock } from '../hooks';
import { overviewKey, securityKey } from '../keys';
import {
  SECURITY_NUMBER_KEYS,
  SECURITY_RULES,
  securityBody,
  securityFormSchema,
  securityToForm,
  type Overview,
  type SecurityFormValues,
} from '../schemas';

const SESSIONS: NumberFieldDef[] = [
  {
    key: 'session_timeout',
    title: 'Session timeout',
    description: 'People are signed out after this long without using the app.',
    unit: 'minutes',
    rule: SECURITY_RULES.session_timeout,
  },
  {
    key: 'otp_expiry_minutes',
    title: 'One-time code expiry',
    description: 'How long a password reset or phone check code works.',
    unit: 'minutes',
    rule: SECURITY_RULES.otp_expiry_minutes,
    variant: 'stepper',
  },
  {
    key: 'otp_max_attempts',
    title: 'Wrong code tries',
    description: 'A code is locked after this many wrong tries.',
    rule: SECURITY_RULES.otp_max_attempts,
    variant: 'stepper',
  },
];

const LIMITS: NumberFieldDef[] = [
  {
    key: 'max_job_applications_hour',
    title: 'Job applications per hour',
    description: 'Most career applications one person can send in an hour.',
    rule: SECURITY_RULES.max_job_applications_hour,
  },
  {
    key: 'profile_photo_max_kb',
    title: 'Profile photo size',
    description: (value) => `Largest profile photo${megabytes(value) ? `, now ${megabytes(value)}` : ''}.`,
    unit: 'KB',
    rule: SECURITY_RULES.profile_photo_max_kb,
  },
  {
    key: 'cv_upload_max_kb',
    title: 'CV upload size',
    description: (value) => `Largest CV file${megabytes(value) ? `, now ${megabytes(value)}` : ''}.`,
    unit: 'KB',
    rule: SECURITY_RULES.cv_upload_max_kb,
  },
];

const PERFORMANCE: NumberFieldDef[] = [
  {
    key: 'cache_ttl_seconds',
    title: 'Settings cache time',
    description: 'How long the portal keeps its settings before it reads them again.',
    unit: 'seconds',
    rule: SECURITY_RULES.cache_ttl_seconds,
  },
];

const LEAD_HOURS: NumberFieldDef = {
  key: 'exitpass_lead_hours',
  title: 'Lead time',
  description: 'Hours before 00:00 of the departure date. With 12, a pass for tomorrow must be created by 12:00 today.',
  unit: 'hours',
  rule: SECURITY_RULES.exitpass_lead_hours,
  variant: 'stepper',
};

const PLACEHOLDER: SecurityFormValues = {
  session_timeout: '',
  otp_expiry_minutes: '',
  otp_max_attempts: '',
  max_job_applications_hour: '',
  profile_photo_max_kb: '',
  cv_upload_max_kb: '',
  cache_ttl_seconds: '',
  exitpass_lead_time_enabled: false,
  exitpass_lead_hours: '',
};

const FORM_FIELDS = [...SECURITY_NUMBER_KEYS, 'exitpass_lead_time_enabled'];

/**
 * Security (SET-21): sign-in sessions, one-time codes, upload sizes, the settings cache and the exit pass lead-time rule, as
 * one form with "Save" in the bar. Each number is checked against the website's range before anything is sent, and a 422 from
 * the server is put under the field it names. The form follows the server's values until the person has typed something; a
 * change made elsewhere does not wipe what they are typing. Offline, everything is grey and the saved values stay readable.
 */
export function SecurityScreen() {
  return (
    <AccessGate title="Security">
      <SecurityBody />
    </AccessGate>
  );
}

function SecurityBody() {
  const query = useSecurity();
  const client = useSettingsClient();
  const online = useIsOnline();
  const [saving, setSaving] = useState(false);
  const guard = useSaveGuard();

  const serverValues = useMemo(() => (query.data ? securityToForm(query.data) : undefined), [query.data]);
  const form = useForm<SecurityFormValues>({
    resolver: zodResolver(securityFormSchema),
    defaultValues: PLACEHOLDER,
    values: serverValues,
    resetOptions: { keepDirtyValues: true },
  });
  const { control, handleSubmit, reset, formState } = form;

  const submit = handleSubmit(async (values) => {
    if (!guard.enter()) return;
    setSaving(true);
    try {
      const saved = await saveSecurity(securityBody(values));
      storeBlock(client, securityKey(), saved);
      writeBlock<Overview>(client, overviewKey(), (overview) => ({
        ...overview,
        security: { session_timeout: saved.session_timeout, otp_expiry_minutes: saved.otp_expiry_minutes },
      }));
      refreshOverview(client);
      reset(securityToForm(saved), { keepDirtyValues: false });
      toast({ message: 'Security settings saved' });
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

  // While a save is out every field is locked: the saved answer resets the form, so typing now would be lost.
  const locked = !online || saving;
  const canSave = online && !saving && query.data !== undefined && formState.isDirty;

  return (
    <Frame
      testID="security-screen"
      title="Security"
      onRefresh={() => query.refetch()}
      trailing={{ label: saving ? 'Saving…' : 'Save', disabled: !canSave, onPress: () => void submit(), testID: 'security-save' }}
    >
      <QueryBody query={query} title="the security settings" rows={5}>
        {() => (
          <>
            <Group>
              <Section title="SIGN-IN AND SESSIONS" variant="small">
                <Card testID="security-sessions" separatorInset={16}>
                  {SESSIONS.map((def) => (
                    <NumberFormField key={def.key} control={control} def={def} disabled={locked} />
                  ))}
                </Card>
              </Section>
            </Group>
            <Group>
              <Section title="LIMITS AND UPLOAD SIZES" variant="small">
                <Card testID="security-limits" separatorInset={16}>
                  {LIMITS.map((def) => (
                    <NumberFormField key={def.key} control={control} def={def} disabled={locked} />
                  ))}
                </Card>
              </Section>
            </Group>
            <Group>
              <Section title="PERFORMANCE" variant="small">
                <Card testID="security-performance" separatorInset={16}>
                  {PERFORMANCE.map((def) => (
                    <NumberFormField key={def.key} control={control} def={def} disabled={locked} />
                  ))}
                </Card>
              </Section>
            </Group>
            <Group footer="Changes apply to the portal and to CoraFlow, for everyone.">
              <Section title="EXIT PASS CREATION" variant="small">
                <Card testID="security-exit-pass" separatorInset={16}>
                  <Controller
                    control={control}
                    name="exitpass_lead_time_enabled"
                    render={({ field }) => (
                      <SwitchRow
                        testID="field-exitpass_lead_time_enabled"
                        icon="clock"
                        title="Require a lead time"
                        subtitle="Staff can't create a pass for today. HODs creating for their own department are exempt."
                        value={field.value}
                        disabled={locked}
                        onChange={field.onChange}
                      />
                    )}
                  />
                  <NumberFormField control={control} def={LEAD_HOURS} disabled={locked} />
                </Card>
              </Section>
            </Group>
          </>
        )}
      </QueryBody>
    </Frame>
  );
}
