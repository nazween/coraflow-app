/**
 * Check times (parity row FSMS-15): when each service starts and when each timed record form's checks are due, for the whole
 * resort. One save sends both, as the website does (`section: "times"`): the three service starts and every timed form's times,
 * the ones not changed here sent as the server has them now, because the server replaces both with what it is sent.
 */
import React, { useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { TimeField } from '@/features/opskit';

import { Field, Group, Section, Text, useTheme } from '@/ui';

import { useFsmsBootstrap } from '../../board/hooks';
import type { FsmsBootstrap } from '../../schemas';
import { SettingsPageFrame, SettingsForbidden } from '../components/AdminFrame';
import { SaveBar } from '../components/SaveBar';
import { timesFields } from '../format';
import { useFreshForm } from '../freshForm';
import { useSendSave, useSettingsPage } from '../hooks';
import { timesPayload } from '../payloads';
import { parseClockList, timesFormSchema, type FsmsSettings, type TimesFormValues } from '../schemas';

const TEST_ID = 'fsms-times';

/** The times of the settings as the form's fields hold them: a service start as it is, a form's times joined by commas. */
const timesValues = (settings: FsmsSettings): TimesFormValues => ({
  ...settings.service_times,
  ...Object.fromEntries(Object.entries(settings.form_times).map(([key, times]) => [key, times.join(', ')])),
});

/** The form of the screen. Its own Save sends both parts whole. */
function TimesForm({ settings, defs }: { settings: FsmsSettings; defs: FsmsBootstrap | null }) {
  const { space } = useTheme();
  const { send, sending, error } = useSendSave();
  const fields = useMemo(() => timesFields(settings, defs), [settings, defs]);
  const schema = useMemo(() => timesFormSchema(fields.services, fields.forms), [fields]);
  const loaded = useMemo(() => timesValues(settings), [settings]);
  const form = useForm<TimesFormValues>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: loaded,
  });
  const { control, handleSubmit, formState, reset } = form;
  // Read here so the form keeps track of which fields were changed: the save sends only those as typed.
  const { dirtyFields } = formState;
  // Newer settings: every time not changed here takes the server's value now; a changed one keeps what was typed.
  useFreshForm(form, loaded);

  const submit = handleSubmit(async (values) => {
    // The whole of both is sent, so the server keeps the times this screen did not change: those as the server has them now.
    const changed = dirtyFields as Partial<Record<string, boolean>>;
    const typed = (key: string): string | undefined => (changed[key] ? values[key] : undefined);
    const serviceTimes = Object.fromEntries(
      fields.services.map((service) => [service.key, typed(service.key)?.trim() ?? settings.service_times[service.key] ?? values[service.key].trim()]),
    );
    const formTimes = Object.fromEntries(
      fields.forms.map((entry) => {
        const text = typed(entry.key);
        const now = settings.form_times[entry.key];
        return [entry.key, text !== undefined || now === undefined ? parseClockList(text ?? values[entry.key]) : [...now]];
      }),
    );
    if (await send(timesPayload(serviceTimes, formTimes))) reset(values);
  });

  return (
    <>
      <Group>
        <Section variant="small" title="Service start times">
          <Text role="caption" tone="muted" style={{ marginBottom: space.md }}>
            Cooking and buffet checks are due from the start of the service, and count as missed 3 hours after it.
          </Text>
          {fields.services.map((service) => (
            <Controller
              key={service.key}
              control={control}
              name={service.key}
              render={({ field, fieldState }) => (
                <TimeField
                  label={`${service.label} start`}
                  hint="Cooking and buffet checks count from here."
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
                  minuteStep={1}
                />
              )}
            />
          ))}
        </Section>
      </Group>
      <Group>
        <Section variant="small" title="Check times">
          <Text role="caption" tone="muted" style={{ marginBottom: space.md }}>
            A check shows as due 30 minutes before its time and is missed 45 minutes after. Equipment can have times of its own under Equipment.
          </Text>
          {fields.forms.map((entry) => (
            <Controller
              key={entry.key}
              control={control}
              name={entry.key}
              render={({ field, fieldState }) => (
                <Field
                  testID={`${TEST_ID}-${entry.key}`}
                  label={entry.label}
                  hint="24-hour times separated by commas."
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
                  autoCorrect={false}
                  autoCapitalize="none"
                />
              )}
            />
          ))}
        </Section>
      </Group>
      <Group>
        <SaveBar
          label="Save times"
          onPress={() => void submit()}
          busy={sending}
          invalid={!formState.isValid}
          nothingToSave={!formState.isDirty}
          error={error}
          testID={`${TEST_ID}-save`}
        />
      </Group>
    </>
  );
}

export function TimesScreen() {
  const page = useSettingsPage();
  const bootstrap = useFsmsBootstrap();

  if (!page.admin) return <SettingsForbidden title="Check times" testID={TEST_ID} />;

  return (
    <SettingsPageFrame
      title="Check times"
      testID={TEST_ID}
      forbidden={page.forbidden}
      query={page.query}
      lead="When each service starts and when each timed check is due. Each record form keeps at least one time."
    >
      {(settings) => <TimesForm settings={settings} defs={bootstrap.data?.data ?? null} />}
    </SettingsPageFrame>
  );
}
