import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useIsOnline } from '@/lib/net';
import { Field, Group, haptic, toast, useTheme } from '@/ui';

import { saveGateway } from '../api';
import { AccessGate, Frame, QueryBody } from '../components/Frame';
import { applyServerFields } from '../formErrors';
import { failureSentence, refreshStatus, storeSettings, useNotificationSettings, useSaveGuard } from '../hooks';
import {
  KEY_EMPTY_PLACEHOLDER,
  KEY_SAVED_PLACEHOLDER,
  gatewayBody,
  gatewayFormSchema,
  gatewayToForm,
  type GatewayFormValues,
} from '../schemas';

export const NOTIFICATIONS_ROUTE = '/m/settings/notifications';

const EMPTY: GatewayFormValues = { base_url: '', instance: '', api_key: '' };
const FORM_FIELDS = ['base_url', 'instance', 'api_key'];

/**
 * Gateway settings (SET-05): the address, the instance and the API key of the WhatsApp gateway, as one form with "Save" in the
 * bar. The API key is write-only: the field is empty when the screen opens, and when a key is saved its placeholder says
 * "Saved · type to replace". No stored key is ever read from the server or shown. Leaving the key empty keeps the saved one.
 * After a save the key field is empty again. The provider is fixed and not part of the form.
 */
export function GatewayScreen() {
  return (
    <AccessGate title="Gateway settings" backTo={NOTIFICATIONS_ROUTE} backLabel="Back to Notifications">
      <GatewayBody />
    </AccessGate>
  );
}

function GatewayBody() {
  const query = useNotificationSettings();
  const client = useQueryClient();
  const online = useIsOnline();
  const { space } = useTheme();
  const guard = useSaveGuard();
  const [saving, setSaving] = useState(false);

  const serverValues = useMemo(() => (query.data ? gatewayToForm(query.data.gateway) : undefined), [query.data]);
  const form = useForm<GatewayFormValues>({
    resolver: zodResolver(gatewayFormSchema),
    defaultValues: EMPTY,
    values: serverValues,
    // What the person has typed stays when the server's copy is refreshed under them (a pull to refresh, a notice).
    resetOptions: { keepDirtyValues: true },
  });
  const { control, handleSubmit, reset } = form;

  const submit = handleSubmit(async (values) => {
    if (!guard.enter()) return;
    setSaving(true);
    try {
      const saved = await saveGateway(gatewayBody(values));
      storeSettings(client, saved);
      // The server forgot its WhatsApp answer when the gateway changed: ask again, so the card shows the new state.
      refreshStatus(client);
      // Not keeping what was typed: the key field must come back empty (resetOptions would otherwise keep it).
      reset(gatewayToForm(saved.gateway), { keepDirtyValues: false });
      haptic('success');
      toast({ message: 'Gateway settings saved' });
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

  const keyConfigured = query.data?.gateway.key_configured ?? false;
  const locked = !online || saving;

  return (
    <Frame
      testID="gateway-screen"
      title="Gateway settings"
      backTo={NOTIFICATIONS_ROUTE}
      backLabel="Back to Notifications"
      onRefresh={() => query.refetch()}
      trailing={query.data ? { label: 'Save', testID: 'gateway-save', disabled: locked, onPress: () => void submit() } : undefined}
    >
      <QueryBody query={query} title="the gateway settings" rows={3}>
        {() => (
          <Group footer="The API key stays on the portal and is never shown again. Leave it empty to keep the saved key.">
            <Controller
              control={control}
              name="base_url"
              render={({ field, fieldState }) => (
                <Field
                  ref={field.ref}
                  testID="gateway-base-url"
                  label="BASE URL"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="URL"
                  returnKeyType="next"
                  disabled={locked}
                  style={{ marginBottom: space.xs }}
                />
              )}
            />
            <Controller
              control={control}
              name="instance"
              render={({ field, fieldState }) => (
                <Field
                  ref={field.ref}
                  testID="gateway-instance"
                  label="INSTANCE"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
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
              name="api_key"
              render={({ field, fieldState }) => (
                <Field
                  ref={field.ref}
                  testID="gateway-api-key"
                  label="API KEY"
                  secure
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
                  placeholder={keyConfigured ? KEY_SAVED_PLACEHOLDER : KEY_EMPTY_PLACEHOLDER}
                  autoComplete="off"
                  returnKeyType="done"
                  onSubmitEditing={() => void submit()}
                  disabled={locked}
                />
              )}
            />
          </Group>
        )}
      </QueryBody>
    </Frame>
  );
}
