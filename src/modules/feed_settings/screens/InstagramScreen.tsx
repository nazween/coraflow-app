import { zodResolver } from '@hookform/resolvers/zod';
import type { UseQueryResult } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';

import type { ApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { formatDateTime, relativeTime } from '@/lib/format';
import { Button, Card, Group, Pill, Row, Section, haptic, toast, useTheme } from '@/ui';

import { putInstagramToken } from '../api';
import { AccessGate, Frame } from '../components/Frame';
import { QueryBody } from '../components/QueryBody';
import { SecretField } from '../components/SecretField';
import { keyPill } from '../components/StatusPills';
import { TestButton } from '../components/TestButton';
import { applyServerFields } from '../formErrors';
import { failureSentence, patchSettings, useFeedSettings, useInstagramStats, useSettingsClient } from '../hooks';
import { expiryLine, expiryOf, expiryWords } from '../instagram';
import type { FeedSettings, InstagramStats } from '../schemas';

const tokenFormSchema = z.object({
  access_token: z.string().trim().min(1, 'Paste the new token first.').max(1000, 'That token is too long.'),
});
type TokenForm = z.infer<typeof tokenFormSchema>;

/**
 * Instagram (FSET-11): the state of the connection (token, expiry, last update, last sync), the numbers (posts stored,
 * last scraped), a field to paste a new token, and "Test token".
 *
 * Pasting a token and pressing "Save token" sends it to the server, which checks it with Instagram first and stores it only
 * when Instagram accepts it. A refused token is a 422 whose message is shown under the field. The token is never shown
 * back: the field is empty on every open and its placeholder says whether one is saved. The numbers query is never
 * written to disk.
 */
export function InstagramScreen() {
  return (
    <AccessGate title="Instagram">
      <InstagramBody />
    </AccessGate>
  );
}

/** The words of a numbers row whose request failed, so it never reads like "never scraped". Pull down to try again. */
export const STATS_FAILED = "Couldn't load";

function InstagramBody() {
  const query = useFeedSettings();
  const stats = useInstagramStats();
  // Pulling down asks again for both: the settings and the numbers, which have their own request.
  const refresh = () => Promise.all([query.refetch(), stats.refetch()]);
  return (
    <Frame testID="instagram-screen" title="Instagram" onRefresh={refresh}>
      <QueryBody query={query} title="Instagram" rows={4}>
        {(settings) => <InstagramContent settings={settings} stats={stats} />}
      </QueryBody>
    </Frame>
  );
}

interface InstagramContentProps {
  settings: FeedSettings;
  stats: UseQueryResult<InstagramStats, ApiError>;
}

function InstagramContent({ settings, stats }: InstagramContentProps) {
  const { space } = useTheme();
  const client = useSettingsClient();
  const online = useIsOnline();
  const [saving, setSaving] = useState(false);
  const form = useForm<TokenForm>({ defaultValues: { access_token: '' }, resolver: zodResolver(tokenFormSchema) as never });
  const typed = useWatch({ control: form.control, name: 'access_token' });
  const { instagram } = settings;

  const submit = form.handleSubmit(async (values) => {
    setSaving(true);
    try {
      const saved = await putInstagramToken(values.access_token);
      patchSettings(client, (s) => ({ ...s, instagram: saved.instagram }));
      form.reset({ access_token: '' });
      toast({ message: saved.message ?? 'Instagram token saved' });
    } catch (error) {
      haptic('error');
      if (!applyServerFields(form, error, ['access_token'])) toast({ message: failureSentence(error), tone: 'danger' });
    } finally {
      setSaving(false);
    }
  });

  const expiry = expiryOf(instagram.token_expires_at);
  const words = expiryWords(expiry);
  const tokenPill = keyPill(instagram.configured, true);
  const dash = '–';

  return (
    <>
      <Group>
        <Section title="CONNECTION" variant="small">
          <Card>
            <Row
              title="Access token"
              trailing={<Pill label={tokenPill.label} icon={tokenPill.icon} tone={tokenPill.tone} />}
              accessibilityLabel={`Access token, ${tokenPill.label}`}
            />
            <Row
              title="Expires"
              value={instagram.configured ? expiryLine(instagram.token_expires_at) : dash}
              trailing={
                instagram.configured && words && expiry.state !== 'ok' ? (
                  <Pill label={words} icon={expiry.state === 'expired' ? 'alert' : 'clock'} tone={expiry.state === 'expired' ? 'danger' : 'coral'} />
                ) : undefined
              }
            />
            <Row title="Token last updated" value={formatDateTime(instagram.token_updated_at) || dash} />
            <Row
              title="Last sync"
              value={relativeTime(instagram.last_sync_at) || dash}
              subtitle={instagram.last_sync_summary ?? undefined}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="POSTS" variant="small">
          <Card>
            <Row
              testID="stats-total"
              title="Posts stored"
              value={stats.data ? String(stats.data.total_posts) : stats.isError ? STATS_FAILED : '…'}
            />
            <Row
              testID="stats-last-scraped"
              title="Last scraped"
              value={stats.data ? formatDateTime(stats.data.last_scraped) || 'Never' : stats.isError ? STATS_FAILED : '…'}
            />
          </Card>
        </Section>
      </Group>

      <Group footer="Instagram checks the token before it is saved. A token that is refused changes nothing.">
        <Section title="REPLACE TOKEN" variant="small">
          <Card padded>
            <View style={{ gap: space.md }}>
            <Controller
              control={form.control}
              name="access_token"
              render={({ field, fieldState }) => (
                <SecretField
                  ref={field.ref}
                  testID="instagram-token-field"
                  label="New access token"
                  emptyPlaceholder="Paste the Instagram token"
                  configured={instagram.configured}
                  value={field.value}
                  onChange={field.onChange}
                  error={fieldState.error?.message}
                  disabled={!online || saving}
                />
              )}
            />
            <Button
              testID="save-instagram-token"
              label="Save token"
              variant="primary"
              block
              loading={saving}
              loadingLabel="Checking…"
              disabled={!online || typed.trim() === ''}
              onPress={() => void submit()}
            />
            </View>
          </Card>
        </Section>
      </Group>

      <Group footer="Tests the token that is saved.">
        <TestButton service="instagram" label="Test token" disabled={!online || saving} />
      </Group>
    </>
  );
}
