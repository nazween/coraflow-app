import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Button, Card, Group, Pill, Section, Text, confirm, haptic, toast, useTheme } from '@/ui';

import { createImportToken, putGoogleReviews } from '../api';
import { AccessGate, Frame } from '../components/Frame';
import { QueryBody } from '../components/QueryBody';
import { keyPill } from '../components/StatusPills';
import { AutoSaveSwitchRow } from '../components/SwitchRow';
import { TokenOnceSheet } from '../components/TokenOnceSheet';
import { failureSentence, patchGoogleReviews, patchSettings, useGoogleReviews, useSaveQueue, useSettingsClient } from '../hooks';
import type { GoogleReviewsBlock } from '../schemas';

/**
 * The Google Reviews scraper (FSET-12): an Enabled switch that saves as it is flipped, and "New import token".
 *
 * The token is shown once. It lives in this component's state and nowhere else: it is not written to the query cache (the
 * queries here hold only `{enabled, token_configured}`), not logged and not kept by the sheet after it closes. Closing
 * the sheet drops it; the server cannot show it again, so the next one is a new token.
 */
export function GoogleReviewsScreen() {
  return (
    <AccessGate title="Google Reviews scraper">
      <GoogleReviewsBody />
    </AccessGate>
  );
}

function GoogleReviewsBody() {
  const { space } = useTheme();
  const query = useGoogleReviews();
  const client = useSettingsClient();
  const online = useIsOnline();
  const queue = useSaveQueue('google_reviews');
  /** The new token while the sheet shows it. Never anywhere else. */
  const [token, setToken] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  /** "New import token": screen reader focus goes back to it when the token sheet closes. */
  const newTokenButton = useRef<View>(null);

  /** Keeps the overview's copy of the block in step with this screen's own query. */
  const store = (block: GoogleReviewsBlock) => {
    patchGoogleReviews(client, () => block);
    patchSettings(client, (s) => ({ ...s, google_reviews: block }));
  };

  const saveEnabled = (next: boolean) =>
    queue(async () => {
      store(await putGoogleReviews(next));
    });

  const makeToken = async (current: GoogleReviewsBlock) => {
    if (making) return;
    const confirmed = await confirm({
      title: 'Make a new import token?',
      message: current.token_configured
        ? 'The old token stops working at once. Whatever imports reviews with it must be given the new one.'
        : 'A token will be made and shown once.',
      confirmLabel: 'Make new token',
      destructive: current.token_configured,
    });
    if (!confirmed) return;

    setMaking(true);
    try {
      const made = await createImportToken();
      if (made === null) {
        // The server never repeats a token: this answer was a replay. Nothing to show.
        toast({ message: 'That token was already shown once. Make a new one.', tone: 'danger' });
      } else {
        setToken(made);
        store({ ...current, token_configured: true });
      }
    } catch (error) {
      haptic('error');
      toast({ message: failureSentence(error), tone: 'danger' });
    } finally {
      setMaking(false);
    }
  };

  return (
    <Frame testID="google-reviews-screen" title="Google Reviews scraper" onRefresh={() => query.refetch()}>
      <QueryBody query={query} title="the scraper" rows={3}>
        {(block) => (
          <>
            <Group>
              <Text role="subhead" tone="muted" light style={{ marginHorizontal: space.xs }}>
                The review scraper sends Google reviews to the portal with an import token.
              </Text>
            </Group>
            <Group>
              <Card>
                <AutoSaveSwitchRow
                  testID="switch-scraper-enabled"
                  icon="starbubble"
                  title="Enabled"
                  subtitle="Accept reviews from the scraper"
                  value={block.enabled}
                  disabled={!online}
                  onSave={saveEnabled}
                />
              </Card>
            </Group>
            <Group footer="You see a new token only once, when you make it.">
              <Section title="IMPORT TOKEN" variant="small">
                <Card padded>
                  <View style={{ gap: space.md }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
                      <Text role="callout" style={{ flexShrink: 1 }}>
                        Import token
                      </Text>
                      {(() => {
                        const pill = keyPill(block.token_configured, block.enabled);
                        return <Pill label={pill.label} icon={pill.icon} tone={pill.tone} />;
                      })()}
                    </View>
                    <Button
                      ref={newTokenButton}
                      testID="new-import-token"
                      label="New import token"
                      icon="key"
                      variant="secondary"
                      block
                      loading={making}
                      disabled={!online}
                      onPress={() => void makeToken(block)}
                    />
                  </View>
                </Card>
              </Section>
            </Group>
          </>
        )}
      </QueryBody>
      <TokenOnceSheet token={token} onClose={() => setToken(null)} opener={newTokenButton} />
    </Frame>
  );
}
