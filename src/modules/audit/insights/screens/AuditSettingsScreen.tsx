/**
 * Audit settings. Anyone with audit access can read them. Save needs `audit.settings` and is online only.
 * A secret is shown as Set or Not set. The stored value is never put in the field, and it is sent only when a new
 * value is typed. Mail-server keys are not on this form.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { Button, Card, Field, ForbiddenState, Group, Section, Segmented, Text, toast } from '@/ui';

import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import { fetchSettings, saveAuditSettings } from '../api';
import { InsightFrame, LoadBlock } from '../components/Parts';
import { choiceLabel, settingLabel } from '../format';
import { OFFLINE, useInsightAccess, useKeptKey, useOnlineWrite, useRefreshSettings } from '../hooks';
import { SETTINGS_ROUTE } from '../routes';
import { ACTION_PRIORITIES, SCORE_DISPLAYS, auditFormValues, secretStatus, settingsPayload, visibleSecrets, type SettingsMap } from '../schemas';

type AuditValues = Record<string, string>;

function formSeed(map: SettingsMap): AuditValues {
  const values = auditFormValues(map);
  if (!(SCORE_DISPLAYS as readonly string[]).includes(values.score_display ?? '')) values.score_display = 'percentage';
  if (!(ACTION_PRIORITIES as readonly string[]).includes(values.default_action_priority ?? '')) values.default_action_priority = 'medium';
  for (const key of visibleSecrets(map)) values[key] = '';
  return values;
}

function AuditForm({ map, canWrite }: { map: SettingsMap; canWrite: boolean }) {
  const refresh = useRefreshSettings();
  const onlineWrite = useOnlineWrite();
  const { keyFor, forget } = useKeptKey();
  const seed = useMemo(() => formSeed(map), [map]);
  const seedKey = JSON.stringify(seed);
  const form = useForm<AuditValues>({ defaultValues: seed });
  const seen = useRef(seedKey);

  useEffect(() => {
    if (seen.current === seedKey) return;
    seen.current = seedKey;
    form.reset(JSON.parse(seedKey) as AuditValues);
  }, [seedKey, form]);

  const plainKeys = Object.keys(auditFormValues(map));
  const secrets = visibleSecrets(map);
  const names = [...plainKeys, ...secrets];
  const nameKey = names.join('|');
  const fieldMap = useMemo(() => {
    const mapped: Record<string, string> = {};
    for (const key of nameKey === '' ? [] : nameKey.split('|')) {
      mapped[key] = key;
      mapped[`settings.${key}`] = key;
    }
    return mapped;
  }, [nameKey]);

  const { submit, busy } = useSubmit<[AuditValues], boolean, AuditValues>(
    async (values) => {
      const payload = settingsPayload(values, values);
      const result = await onlineWrite(() => saveAuditSettings(values, values, keyFor(payload)));
      if (result === OFFLINE) return false;
      forget(payload);
      await refresh();
      toast({ message: 'Settings saved', tone: 'success' });
      return true;
    },
    { form, fieldOptions: { map: fieldMap, only: names } },
  );

  const save = form.handleSubmit(async (values) => {
    await submit(values);
  });

  return (
    <Group testID="audit-settings-form" footer={canWrite ? 'A secret is replaced only when you type a new value.' : 'A manager can change these settings.'}>
      <Section title="Audit settings" variant="small" />
      <Card>
        {plainKeys.map((key) => (
          <SettingControl key={key} name={key} control={form.control} disabled={!canWrite} />
        ))}
      </Card>
      {secrets.length > 0 ? (
        <>
          <Section title="Secrets" variant="small" />
          <Card>
            {secrets.map((key) => (
              <Controller
                key={key}
                control={form.control}
                name={key}
                render={({ field, fieldState }) => (
                  <Field
                    testID={`audit-settings-${key}`}
                    label={settingLabel(key)}
                    accessibilityLabel={`${settingLabel(key)}, ${secretStatus(map.secrets[key] === true)}, new value`}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    secure
                    disabled={!canWrite}
                    error={fieldState.error?.message}
                    hint={`${secretStatus(map.secrets[key] === true)}. Leave this empty to keep the saved value.`}
                  />
                )}
              />
            ))}
          </Card>
        </>
      ) : null}
      {canWrite ? <Button testID="audit-settings-save" label="Save settings" block loading={busy} onPress={() => void save()} style={{ marginTop: 12 }} /> : null}
    </Group>
  );
}

function SettingControl({ name, control, disabled }: { name: string; control: ReturnType<typeof useForm<AuditValues>>['control']; disabled: boolean }) {
  if (name === 'score_display') return <ChoiceControl name={name} control={control} disabled={disabled} options={SCORE_DISPLAYS} />;
  if (name === 'default_action_priority') return <ChoiceControl name={name} control={control} disabled={disabled} options={ACTION_PRIORITIES} />;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field
          testID={`audit-settings-${name}`}
          label={settingLabel(name)}
          value={field.value ?? ''}
          onChange={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
          disabled={disabled}
          keyboardType={name === 'action_due_days' ? 'number-pad' : 'default'}
        />
      )}
    />
  );
}

function ChoiceControl({
  name,
  control,
  disabled,
  options,
}: {
  name: string;
  control: ReturnType<typeof useForm<AuditValues>>['control'];
  disabled: boolean;
  options: readonly string[];
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const current = options.includes(field.value) ? field.value : options[0];
        return (
          <>
            <Segmented
              testID={`audit-settings-${name}`}
              accessibilityLabel={settingLabel(name)}
              value={current}
              disabled={disabled}
              options={options.map((option) => ({ value: option, label: choiceLabel(option) }))}
              onChange={(value) => field.onChange(value)}
            />
            {fieldState.error?.message ? <Text tone="danger">{fieldState.error.message}</Text> : null}
          </>
        );
      }}
    />
  );
}

function AuditBody({ canWrite }: { canWrite: boolean }) {
  const goBack = useGoBack(SETTINGS_ROUTE);
  const settings = useApiQuery(auditKeys.settings('audit'), ({ signal }) => fetchSettings(signal));
  return (
    <InsightFrame title="Audit settings" testID="audit-settings-audit" onBack={goBack} onRefresh={() => settings.refetch()} refreshing={settings.isRefetching}>
      <LoadBlock query={settings} title="Couldn't load audit settings" testID="audit-settings-audit-load">
        {(map) => <AuditForm map={map} canWrite={canWrite} />}
      </LoadBlock>
    </InsightFrame>
  );
}

export function AuditSettingsScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(SETTINGS_ROUTE);
  if (!access.access) {
    return (
      <InsightFrame title="Audit settings" onBack={goBack} testID="audit-settings-audit">
        <Group>
          <ForbiddenState testID="audit-settings-audit-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <AuditBody canWrite={access.settings} />;
}
