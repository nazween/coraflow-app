import React, { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Card, Field, Group, Section, haptic, toast, useTheme } from '@/ui';

import { saveBranding } from '../api';
import { AccessGate, Frame, QueryBody } from '../components/Frame';
import { NumberFormField, type NumberFieldDef } from '../components/NumberFormField';
import { SwitchRow } from '../components/SwitchRow';
import { applyServerFields } from '../formErrors';
import { failureSentence, refreshOverview, storeBlock, useBranding, useSaveGuard, useSettingsClient, writeBlock } from '../hooks';
import { brandingKey, overviewKey } from '../keys';
import {
  BRANDING_NUMBER_KEYS,
  BRANDING_RULES,
  brandingBody,
  brandingFormSchema,
  brandingToForm,
  type BrandingFormValues,
  type Overview,
} from '../schemas';

const LISTS: NumberFieldDef[] = [
  {
    key: 'default_pagination',
    title: 'Items per page',
    description: 'How many rows a list shows before it loads more.',
    rule: BRANDING_RULES.default_pagination,
  },
  {
    key: 'calendar_items_per_page',
    title: 'Calendar items per page',
    description: 'How many calendar items one page of the event list shows.',
    rule: BRANDING_RULES.calendar_items_per_page,
  },
];

const TEXT_LIMITS: NumberFieldDef[] = [
  {
    key: 'activity_title_max_length',
    title: 'Activity title length',
    description: 'Longest title an activity can have.',
    unit: 'characters',
    rule: BRANDING_RULES.activity_title_max_length,
  },
  {
    key: 'buggy_notes_max_length',
    title: 'Buggy request notes length',
    description: 'Longest note on a buggy request.',
    unit: 'characters',
    rule: BRANDING_RULES.buggy_notes_max_length,
  },
  {
    key: 'feed_youtube_url_max',
    title: 'YouTube link length',
    description: 'Longest YouTube link in a feed post.',
    unit: 'characters',
    rule: BRANDING_RULES.feed_youtube_url_max,
  },
];

const MONEY: NumberFieldDef[] = [
  {
    key: 'service_charge_months',
    title: 'Service charge months',
    description: 'How many months of service charge to show.',
    unit: 'months',
    rule: BRANDING_RULES.service_charge_months,
  },
  {
    key: 'city_ledger_credit_limit',
    title: 'City ledger credit limit',
    description: 'Default credit limit for each employee.',
    rule: BRANDING_RULES.city_ledger_credit_limit,
  },
  {
    key: 'city_ledger_tx_limit',
    title: 'City ledger transactions shown',
    description: 'How many recent transactions to show.',
    rule: BRANDING_RULES.city_ledger_tx_limit,
  },
];

const PLACEHOLDER: BrandingFormValues = {
  default_pagination: '',
  service_charge_months: '',
  city_ledger_credit_limit: '',
  city_ledger_tx_limit: '',
  buggy_notes_max_length: '',
  calendar_items_per_page: '',
  activity_title_max_length: '',
  feed_youtube_url_max: '',
  exitpass_whatsapp_poll: false,
  exitpass_exec_recipients: '',
};

const FORM_FIELDS = [...BRANDING_NUMBER_KEYS, 'exitpass_whatsapp_poll', 'exitpass_exec_recipients'];

/**
 * Branding (SET-23): the exit pass rules, list sizes, text limits and the city ledger numbers, as one form with "Save" in the
 * bar. The Executive Office recipients are required: the website falls back to a name written in its code when the box is
 * empty, and the app never writes one. There is no logo and no Google Reviews token here (decisions D18 and D13). The ranges
 * are the server's and are checked before anything is sent; a 422 is put under the field it names.
 */
export function BrandingScreen() {
  return (
    <AccessGate title="Branding">
      <BrandingBody />
    </AccessGate>
  );
}

function BrandingBody() {
  const query = useBranding();
  const client = useSettingsClient();
  const online = useIsOnline();
  const { space } = useTheme();
  const [saving, setSaving] = useState(false);
  const guard = useSaveGuard();

  const serverValues = useMemo(() => (query.data ? brandingToForm(query.data) : undefined), [query.data]);
  const form = useForm<BrandingFormValues>({
    resolver: zodResolver(brandingFormSchema),
    defaultValues: PLACEHOLDER,
    values: serverValues,
    resetOptions: { keepDirtyValues: true },
  });
  const { control, handleSubmit, reset, formState } = form;

  const submit = handleSubmit(async (values) => {
    if (!guard.enter()) return;
    setSaving(true);
    try {
      const saved = await saveBranding(brandingBody(values));
      storeBlock(client, brandingKey(), saved);
      writeBlock<Overview>(client, overviewKey(), (overview) => ({
        ...overview,
        branding: {
          default_pagination: saved.default_pagination,
          city_ledger_credit_limit: saved.city_ledger_credit_limit,
        },
      }));
      refreshOverview(client);
      reset(brandingToForm(saved), { keepDirtyValues: false });
      toast({ message: 'Branding saved' });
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
      testID="branding-screen"
      title="Branding"
      onRefresh={() => query.refetch()}
      trailing={{ label: saving ? 'Saving…' : 'Save', disabled: !canSave, onPress: () => void submit(), testID: 'branding-save' }}
    >
      <QueryBody query={query} title="the branding settings" rows={5}>
        {() => (
          <>
            <Group>
              <Section title="EXIT PASS" variant="small">
                <Card testID="branding-exit-pass" separatorInset={16}>
                  <Controller
                    control={control}
                    name="exitpass_whatsapp_poll"
                    render={({ field }) => (
                      <SwitchRow
                        testID="field-exitpass_whatsapp_poll"
                        icon="msg"
                        title="WhatsApp poll buttons"
                        subtitle="Show Approve and Decline buttons on WhatsApp exit pass messages."
                        value={field.value}
                        disabled={locked}
                        onChange={field.onChange}
                      />
                    )}
                  />
                  <Controller
                    control={control}
                    name="exitpass_exec_recipients"
                    render={({ field, fieldState }) => (
                      <View testID="field-exitpass_exec_recipients" style={{ paddingHorizontal: space.lg, paddingTop: space.md }}>
                        <Field
                          label="Executive Office recipients"
                          value={field.value}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                          disabled={locked}
                          autoCapitalize="words"
                          returnKeyType="done"
                          placeholder="Names, separated by commas"
                          hint="Who receives approval requests for Executive Office exit passes."
                          error={fieldState.error?.message}
                        />
                      </View>
                    )}
                  />
                </Card>
              </Section>
            </Group>
            <Group>
              <Section title="LISTS AND PAGES" variant="small">
                <Card testID="branding-lists" separatorInset={16}>
                  {LISTS.map((def) => (
                    <NumberFormField key={def.key} control={control} def={def} disabled={locked} />
                  ))}
                </Card>
              </Section>
            </Group>
            <Group>
              <Section title="TEXT LIMITS" variant="small">
                <Card testID="branding-text-limits" separatorInset={16}>
                  {TEXT_LIMITS.map((def) => (
                    <NumberFormField key={def.key} control={control} def={def} disabled={locked} />
                  ))}
                </Card>
              </Section>
            </Group>
            <Group footer="Changes apply to the portal and to CoraFlow, for everyone.">
              <Section title="SERVICE CHARGE AND CITY LEDGER" variant="small">
                <Card testID="branding-money" separatorInset={16}>
                  {MONEY.map((def) => (
                    <NumberFormField key={def.key} control={control} def={def} disabled={locked} />
                  ))}
                </Card>
              </Section>
            </Group>
          </>
        )}
      </QueryBody>
    </Frame>
  );
}
