import { zodResolver } from '@hookform/resolvers/zod';
import React, { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Card, EmptyState, Field, Group, Section, Text, haptic, toast, useTheme } from '@/ui';

import { putExternalReviews, putSource } from '../api';
import { AccessGate, Frame } from '../components/Frame';
import { QueryBody } from '../components/QueryBody';
import { SecretField } from '../components/SecretField';
import { AutoSaveSwitchRow, SwitchRow } from '../components/SwitchRow';
import { TestButton } from '../components/TestButton';
import { applyServerFields } from '../formErrors';
import {
  failureSentence,
  patchSettings,
  readSettings,
  useFeedSettings,
  useSaveQueue,
  useSettingsClient,
} from '../hooks';
import { externalBody, type FeedSettings } from '../schemas';
import {
  applySourceAnswer,
  buildSourceBody,
  defaultsFor,
  formSchemaFor,
  isSourceSlug,
  readSource,
  SOURCE_CONFIGS,
  type SourceConfig,
  type SourceFormValues,
  type SourceSlug,
} from '../sources';

import { CardsScreen } from './CardsScreen';

/**
 * One screen for every source of Settings > Feed (FSET-02 to FSET-05 and FSET-07), driven by the config of the source in
 * `sources.ts`: the route `/m/feed_settings/<source>` names it. `cards` is the card switches, which have their own screen;
 * any other name is "not found".
 */
export function SourceScreen({ slug }: { slug: string | undefined }) {
  if (slug === 'cards') return <CardsScreen />;

  if (!isSourceSlug(slug)) {
    return (
      <AccessGate title="Feed settings">
        <Frame title="Feed settings">
          <Group>
            <EmptyState icon="info" tone="fill" title="We can't find that setting" message="Go back and pick one from the list." />
          </Group>
        </Frame>
      </AccessGate>
    );
  }

  return <SourceLoader slug={slug} />;
}

function SourceLoader({ slug }: { slug: SourceSlug }) {
  const config = SOURCE_CONFIGS[slug];
  return (
    <AccessGate title={config.title}>
      <SourceLoaded config={config} />
    </AccessGate>
  );
}

/** Reads the settings and shows the form; until they are there, the skeleton or the error under the source's own title. */
function SourceLoaded({ config }: { config: SourceConfig }) {
  const query = useFeedSettings();
  if (query.data !== undefined) return <SourceForm config={config} settings={query.data} />;
  return (
    <Frame title={config.title}>
      <QueryBody query={query} title={config.title} rows={3}>
        {() => null}
      </QueryBody>
    </Frame>
  );
}

function SourceForm({ config, settings }: { config: SourceConfig; settings: FeedSettings }) {
  const { space } = useTheme();
  const client = useSettingsClient();
  const online = useIsOnline();
  const sourceQueue = useSaveQueue(`source:${config.slug}`);
  /** The same queue as the overview's Agoda and HolidayCheck switches: all three scraped switches go in one body. */
  const externalQueue = useSaveQueue('external');
  const [saving, setSaving] = useState(false);

  const state = readSource(settings, config.slug);
  const schema = useMemo(() => formSchemaFor(config), [config]);
  const form = useForm<SourceFormValues>({
    defaultValues: defaultsFor(config, state),
    resolver: zodResolver(schema) as never,
  });
  const { isDirty } = form.formState;
  // The inputs a 422 can point at. "enabled" is a switch that shows no error text, so a message about it is a toast.
  const inputNames = useMemo(() => ['api_key', ...config.fields.map((f) => f.name)], [config]);
  const locked = !online || saving;

  const save = form.handleSubmit(async (values) => {
    setSaving(true);
    try {
      const answer = await sourceQueue(() => putSource(config.slug, buildSourceBody(config, values)));
      patchSettings(client, (current) => applySourceAnswer(current, config.slug, answer));
      const fresh = readSettings(client);
      // The key field is emptied: a saved key is never shown, and the next save without one keeps it.
      form.reset(defaultsFor(config, readSource(fresh ?? settings, config.slug)));
      toast({ message: `${config.title} saved` });
    } catch (error) {
      haptic('error');
      if (!applyServerFields(form, error, inputNames)) toast({ message: failureSentence(error), tone: 'danger' });
    } finally {
      setSaving(false);
    }
  });

  /** The scraped Booking.com switch is part of FSET-06: every save sends all three scraped switches. */
  const saveScraped = (change: Partial<FeedSettings['sources']['external']>) =>
    externalQueue(async () => {
      const current = readSettings(client)?.sources.external ?? settings.sources.external;
      const block = await putExternalReviews(externalBody(current, change));
      patchSettings(client, (s) => ({ ...s, sources: { ...s.sources, external: block } }));
    });

  return (
    <Frame
      testID={`source-screen-${config.slug}`}
      title={config.title}
      trailing={{ label: 'Save', onPress: () => void save(), disabled: locked || !isDirty }}
    >
      <Group>
        <Text role="subhead" tone="muted" light style={{ marginHorizontal: space.xs }}>
          {config.blurb}
        </Text>
      </Group>

      {config.enabled ? (
        <Group>
          <Card>
            <Controller
              control={form.control}
              name="enabled"
              render={({ field }) => (
                <SwitchRow
                  testID="switch-enabled"
                  title={config.enabled?.title ?? 'Enabled'}
                  subtitle={config.enabled?.subtitle}
                  value={field.value === true}
                  disabled={locked}
                  onToggle={(next) => field.onChange(next)}
                />
              )}
            />
          </Card>
        </Group>
      ) : null}

      <Group>
        <Section title="DETAILS" variant="small">
          <Card padded>
            <View>
              <Controller
                control={form.control}
                name="api_key"
                render={({ field, fieldState }) => (
                  <SecretField
                    ref={field.ref}
                    testID="secret-field"
                    label={config.secret.label}
                    emptyPlaceholder={config.secret.emptyPlaceholder}
                    configured={state.keyConfigured}
                    value={typeof field.value === 'string' ? field.value : ''}
                    onChange={field.onChange}
                    error={fieldState.error?.message}
                    disabled={locked}
                  />
                )}
              />
              {config.fields.map((spec) => (
                <Controller
                  key={spec.name}
                  control={form.control}
                  name={spec.name}
                  render={({ field, fieldState }) => (
                    <Field
                      ref={field.ref}
                      label={spec.label}
                      value={typeof field.value === 'string' ? field.value : ''}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      error={fieldState.error?.message}
                      hint={spec.hint}
                      placeholder={spec.placeholder}
                      keyboardType={spec.kind === 'integer' ? 'number-pad' : 'default'}
                      autoCapitalize="none"
                      autoCorrect={false}
                      disabled={locked}
                      testID={`field-${spec.name}`}
                    />
                  )}
                />
              ))}
            </View>
          </Card>
        </Section>
      </Group>

      {config.test ? (
        <Group footer="Tests the key that is saved. Save your changes first.">
          <TestButton service={config.test.service} label={config.test.label} disabled={locked} />
        </Group>
      ) : null}

      {config.scraped ? (
        <Group>
          <Section title="SCRAPED REVIEWS" variant="small">
            <Card>
              <AutoSaveSwitchRow
                testID="switch-scraped"
                title={config.scraped.title}
                subtitle={config.scraped.subtitle}
                value={settings.sources.external[config.scraped.key]}
                disabled={!online}
                onSave={(next) => saveScraped({ [config.scraped!.key]: next })}
              />
            </Card>
          </Section>
        </Group>
      ) : null}
    </Frame>
  );
}
