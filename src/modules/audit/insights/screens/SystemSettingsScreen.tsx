/**
 * System settings. Needs `audit.settings`. The website's form has two fields, and the save sends only those two.
 */
import React, { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useSubmit } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { Button, Card, Field, ForbiddenState, Group, Section, Segmented, Text, toast } from '@/ui';

import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import { fetchSystemSettings, saveSystemSettings } from '../api';
import { InsightFrame, LoadBlock } from '../components/Parts';
import { choiceLabel } from '../format';
import { OFFLINE, useInsightAccess, useKeptKey, useOnlineWrite, useRefreshSettings } from '../hooks';
import { SETTINGS_ROUTE } from '../routes';
import { SCORING_METHODS, systemPayload, type SettingsMap } from '../schemas';

interface SystemValues {
  company_name: string;
  scoring_method: string;
}

const FIELDS = ['company_name', 'scoring_method'] as const;

function valuesOf(map: SettingsMap): SystemValues {
  const method = map.values.scoring_method ?? '';
  return {
    company_name: map.values.company_name ?? '',
    scoring_method: (SCORING_METHODS as readonly string[]).includes(method) ? method : 'percentage',
  };
}

function SystemForm({ map }: { map: SettingsMap }) {
  const refresh = useRefreshSettings();
  const onlineWrite = useOnlineWrite();
  const { keyFor, forget } = useKeptKey();
  const seed = JSON.stringify(valuesOf(map));
  const form = useForm<SystemValues>({ defaultValues: valuesOf(map) });
  const seen = useRef(seed);

  useEffect(() => {
    if (seen.current === seed) return;
    seen.current = seed;
    form.reset(JSON.parse(seed) as SystemValues);
  }, [seed, form]);

  const { submit, busy } = useSubmit<[SystemValues], boolean, SystemValues>(
    async (values) => {
      const payload = systemPayload(values);
      const result = await onlineWrite(() => saveSystemSettings(values, keyFor(payload)));
      if (result === OFFLINE) return false;
      forget(payload);
      await refresh();
      toast({ message: 'System settings saved', tone: 'success' });
      return true;
    },
    {
      form,
      fieldOptions: {
        only: FIELDS,
        map: { company_name: 'company_name', scoring_method: 'scoring_method', 'settings.company_name': 'company_name', 'settings.scoring_method': 'scoring_method' },
      },
    },
  );

  return (
    <Group testID="audit-system-form">
      <Section title="System settings" variant="small" />
      <Card>
        <Controller
          control={form.control}
          name="company_name"
          render={({ field, fieldState }) => (
            <Field testID="audit-system-company" label="Company name" value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />
          )}
        />
        <Controller
          control={form.control}
          name="scoring_method"
          render={({ field, fieldState }) => (
            <>
              <Segmented
                testID="audit-system-scoring"
                accessibilityLabel="Default scoring method"
                value={(SCORING_METHODS as readonly string[]).includes(field.value) ? field.value : 'percentage'}
                options={SCORING_METHODS.map((method) => ({ value: method, label: choiceLabel(method) }))}
                onChange={field.onChange}
              />
              {fieldState.error?.message ? <Text tone="danger">{fieldState.error.message}</Text> : null}
            </>
          )}
        />
      </Card>
      <Button testID="audit-system-save" label="Save system settings" block loading={busy} onPress={() => void form.handleSubmit((values) => submit(values))()} style={{ marginTop: 12 }} />
    </Group>
  );
}

function SystemBody() {
  const goBack = useGoBack(SETTINGS_ROUTE);
  const settings = useApiQuery(auditKeys.settings('system'), ({ signal }) => fetchSystemSettings(signal));
  return (
    <InsightFrame title="System settings" testID="audit-system" onBack={goBack} onRefresh={() => settings.refetch()} refreshing={settings.isRefetching}>
      <LoadBlock query={settings} title="Couldn't load system settings" testID="audit-system-load">
        {(map) => <SystemForm map={map} />}
      </LoadBlock>
    </InsightFrame>
  );
}

export function SystemSettingsScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(SETTINGS_ROUTE);
  if (!access.access || !access.settings) {
    return (
      <InsightFrame title="System settings" onBack={goBack} testID="audit-system">
        <Group>
          <ForbiddenState testID="audit-system-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <SystemBody />;
}
