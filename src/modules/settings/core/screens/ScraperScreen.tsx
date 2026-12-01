import React, { useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, type Resolver, type UseFormReturn } from 'react-hook-form';
import { z } from 'zod';

import { isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useIsOnline } from '@/lib/net';
import { Card, Field, Group, LinkButton, Row, Section, haptic, toast, useTheme } from '@/ui';

import { saveScraper, type ScraperChanges } from '../api';
import { AccessGate, Frame, QueryBody } from '../components/Frame';
import { SwitchRow } from '../components/SwitchRow';
import { placeFieldMessages } from '../formErrors';
import {
  failureSentence,
  readBlock,
  refreshOverview,
  storeBlock,
  useSaveGuard,
  useSaveQueue,
  useScraper,
  useSettingsClient,
  writeBlock,
} from '../hooks';
import { overviewKey, scraperKey } from '../keys';
import { scraperFieldProblem, type Overview, type Scraper, type ScraperField, type ScraperSource } from '../schemas';

/** The form's name for one text field of one source. A dot would read as a nested path, so the two parts join with two underscores. */
export const fieldName = (sourceId: string, key: string) => `${sourceId}__${key}`;

type ScraperFormValues = Record<string, string>;

/** What a field holds when the form opens: its stored text, or nothing. A secret is never sent by the server, so it is always empty. */
function startValues(sources: readonly ScraperSource[]): ScraperFormValues {
  const values: ScraperFormValues = {};
  for (const source of sources) {
    for (const field of source.fields) values[fieldName(source.id, field.key)] = field.secret ? '' : (field.value ?? '');
  }
  return values;
}

/** The checks of the form, one per field: the server's own shapes, and "not empty" for a field that has a value now. */
function scraperFormSchema(sources: readonly ScraperSource[]) {
  const shape: Record<string, z.ZodType<string>> = {};
  for (const source of sources) {
    for (const field of source.fields) {
      shape[fieldName(source.id, field.key)] = z
        .string()
        .trim()
        .superRefine((text, ctx) => {
          if (text === '') {
            if (!field.secret && field.value) ctx.addIssue({ code: 'custom', message: 'Enter a value, or leave it as it was.' });
            return;
          }
          const problem = scraperFieldProblem(field.key, text);
          if (problem) ctx.addIssue({ code: 'custom', message: problem });
        });
    }
  }
  return z.object(shape);
}

/** Only what changed, per source: a typed text key that differs from the stored one, and a key typed into a secret field. */
export function changesOf(sources: readonly ScraperSource[], values: ScraperFormValues): ScraperChanges {
  const changes: ScraperChanges = {};
  for (const source of sources) {
    for (const field of source.fields) {
      const text = (values[fieldName(source.id, field.key)] ?? '').trim();
      const changed = field.secret ? text !== '' : text !== '' && text !== (field.value ?? '');
      if (!changed) continue;
      changes[source.id] = { ...changes[source.id], [field.key]: text };
    }
  }
  return changes;
}

const SECRET_PLACEHOLDER = 'Saved · type to replace';

function fieldPlaceholder(field: ScraperField): string | undefined {
  if (!field.secret) return undefined;
  return field.configured ? SECRET_PLACEHOLDER : 'Paste the key';
}

/** A link is opened only when it is a web address; the server's value is not trusted to be one. */
export function isWebAddress(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^https?:\/\/\S+$/i.test(url);
}

/** "Imported 7 · Updated 2 · Errors 1", with the parts the portal did not count left out. */
export function resultLine(result: Scraper['last_result']): string | undefined {
  if (!result) return undefined;
  const parts = [
    result.imported !== null ? `Imported ${result.imported}` : null,
    result.updated !== null ? `Updated ${result.updated}` : null,
    result.errors !== null ? `Errors ${result.errors}` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * Scraper (SET-25): the four review sources, each a card with a switch (saved as it is flipped) and the text fields the portal
 * lists for it, then when the daily run last happened and a link to the website. The text fields are one form with "Save" in
 * the bar that sends only what changed, so a source or key that was not touched is never written. The Google API key is
 * write-only: the box is empty, says "Saved · type to replace" when one is stored, and an empty box keeps the stored key.
 * There is no run button: the app cannot run the scrapers (decision D19), the portal runs them every day, and "Run on the
 * website" opens the portal page that has the button.
 */
export function ScraperScreen() {
  return (
    <AccessGate title="Scraper">
      <ScraperBody />
    </AccessGate>
  );
}

function ScraperBody() {
  const query = useScraper();
  const client = useSettingsClient();
  const online = useIsOnline();
  const { space } = useTheme();
  const queue = useSaveQueue();
  const guard = useSaveGuard();
  const [saving, setSaving] = useState(false);

  const sources = query.data?.sources;
  const serverValues = useMemo(() => (sources ? startValues(sources) : undefined), [sources]);
  const schema = useMemo(() => scraperFormSchema(sources ?? []), [sources]);
  const form = useForm<ScraperFormValues>({
    // The schema is made from the sources at run time, so its input type is a plain record; the form holds text only.
    resolver: zodResolver(schema) as unknown as Resolver<ScraperFormValues>,
    defaultValues: {},
    values: serverValues,
    resetOptions: { keepDirtyValues: true },
  });
  const { control, handleSubmit, reset, formState } = form;

  const adopt = (saved: Scraper) => {
    storeBlock(client, scraperKey(), saved);
    writeBlock<Overview>(client, overviewKey(), (overview) => ({
      ...overview,
      scraper: { ...overview.scraper, sources_enabled: saved.sources_enabled },
    }));
    refreshOverview(client);
  };

  const flip = (id: string, next: boolean) =>
    queue(async () => {
      adopt(await saveScraper({ [id]: { enabled: next } }));
    });

  const submit = handleSubmit(async (values) => {
    const current = readBlock<Scraper>(client, scraperKey());
    if (!current) return;
    const changes = changesOf(current.sources, values);
    if (Object.keys(changes).length === 0) return;
    if (!guard.enter()) return;
    setSaving(true);
    try {
      const saved = await queue(() => saveScraper(changes));
      adopt(saved);
      // The saved answer replaces everything, the typed secret included (a reset() call merges resetOptions, so say so).
      reset(startValues(saved.sources), { keepDirtyValues: false });
      toast({ message: 'Scraper settings saved' });
    } catch (error) {
      if (!placeServerFields(error, form, current.sources)) {
        haptic('error');
        toast({ message: failureSentence(error), tone: 'danger' });
      }
    } finally {
      guard.leave();
      setSaving(false);
    }
  });

  // While a save is out every text field is locked: the saved answer resets the form, so typing now would be lost.
  const locked = !online || saving;
  const canSave = online && !saving && query.data !== undefined && formState.isDirty;

  return (
    <Frame
      testID="scraper-screen"
      title="Scraper"
      onRefresh={() => query.refetch()}
      trailing={{ label: saving ? 'Saving…' : 'Save', disabled: !canSave, onPress: () => void submit(), testID: 'scraper-save' }}
    >
      <QueryBody query={query} title="the scraper settings" rows={4}>
        {(block) => (
          <>
            {block.sources.map((source) => (
              <Group key={source.id}>
                <Card testID={`scraper-source-${source.id}`} separatorInset={16}>
                  <SwitchRow
                    testID={`scraper-switch-${source.id}`}
                    icon="starbubble"
                    title={source.label}
                    subtitle={source.kind || undefined}
                    value={source.enabled}
                    // A flip goes through the same queue as the form's save, so it never races it; only the text is locked.
                    disabled={!online}
                    onSave={(next) => flip(source.id, next)}
                  />
                  {source.fields.map((field) => (
                    <Controller
                      key={field.key}
                      control={control}
                      name={fieldName(source.id, field.key)}
                      render={({ field: input, fieldState }) => (
                        <View
                          testID={`scraper-field-${source.id}-${field.key}`}
                          style={{ paddingHorizontal: space.lg, paddingTop: space.md }}
                        >
                          <Field
                            label={`${source.label} ${field.label}`}
                            value={input.value ?? ''}
                            onChange={input.onChange}
                            onBlur={input.onBlur}
                            secure={field.secret}
                            textContentType={field.secret ? 'none' : undefined}
                            autoCapitalize="none"
                            autoCorrect={false}
                            returnKeyType="done"
                            disabled={locked}
                            placeholder={fieldPlaceholder(field)}
                            hint={field.secret ? 'Write-only. Leave it empty to keep the saved key.' : undefined}
                            error={fieldState.error?.message}
                          />
                        </View>
                      )}
                    />
                  ))}
                </Card>
              </Group>
            ))}

            <Group footer="The portal runs the scrapers every day. The app can't run them: use the website to run them now.">
              <Section title="LAST RUN" variant="small">
                <Card testID="scraper-last-run-card">
                  <Row
                    testID="scraper-last-run"
                    icon="clock"
                    title="Last run"
                    subtitle={resultLine(block.last_result)}
                    value={formatDateTime(block.last_run) || 'Never'}
                  />
                </Card>
              </Section>
              {isWebAddress(block.run_url) ? (
                <LinkButton
                  testID="scraper-run-on-website"
                  label="Run on the website"
                  icon="arrow-r"
                  accessibilityRole="link"
                  accessibilityHint="Opens the portal settings page in your browser"
                  onPress={() => void Linking.openURL(block.run_url as string)}
                  style={{ marginTop: space.sm }}
                />
              ) : null}
            </Group>
          </>
        )}
      </QueryBody>
    </Frame>
  );
}

/**
 * Puts the server's messages (`sources.<id>.<key>`, one per field) under the boxes that have them. Answers false when none
 * of them belongs to a box, so the caller shows the sentence as a toast instead.
 */
function placeServerFields(error: unknown, form: UseFormReturn<ScraperFormValues>, sources: readonly ScraperSource[]): boolean {
  if (!isApiError(error)) return false;
  const known = new Set<string>();
  for (const source of sources) for (const field of source.fields) known.add(fieldName(source.id, field.key));
  // The server names a field `sources.google.api_key`; the form calls it `google__api_key`.
  const renamed: Record<string, string[]> = {};
  for (const [name, messages] of Object.entries(error.fields)) {
    const match = /^sources\.([^.]+)\.(.+)$/.exec(name);
    if (match) renamed[fieldName(match[1], match[2])] = messages;
  }
  return placeFieldMessages(form, renamed, Object.keys(renamed).filter((name) => known.has(name)));
}
