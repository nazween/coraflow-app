import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Card, Group, IconCircle, Section, Stepper, Text, haptic, toast, useTheme } from '@/ui';
import { duration } from '@/ui/theme';

import { putExternalReviews, putSyncInterval } from '../api';
import { AccessGate, APPS_ROUTE, Frame } from '../components/Frame';
import { QueryBody } from '../components/QueryBody';
import { rowStyle } from '../components/rowLayout';
import { SaveMark, type SaveStatus } from '../components/SaveMark';
import { SAVED_TICK_MS, AutoSaveSwitchRow } from '../components/SwitchRow';
import { SourceRow } from '../components/SourceRow';
import { keyPill, onOffPill, type StatusPill } from '../components/StatusPills';
import { patchSettings, readSettings, switchFailureMessage, useFeedSettings, useSaveQueue, useSettingsClient } from '../hooks';
import { expiryOf, expiryWords } from '../instagram';
import { MAX_SYNC_INTERVAL, MIN_SYNC_INTERVAL, externalBody, type FeedSettings } from '../schemas';
import { SOURCE_CONFIGS, readSource, type SourceSlug } from '../sources';

/** The sources that open a detail screen, in the order the list shows them. */
const DETAIL_SOURCES: readonly SourceSlug[] = ['tripadvisor', 'plyx', 'booking', 'google-places'];

/** The sync interval moves in steps of five minutes. */
const INTERVAL_STEP = 5;
/** A pause after the last tap on the stepper before the number is saved, so five taps are one request. */
const INTERVAL_DEBOUNCE_MS = duration.countUp * 2;

const open = (path: string) => router.push(`/m/feed_settings/${path}` as never);

/**
 * The overview of Settings > Feed (FSET-01): four groups of rows, each showing its state as capsules with an icon and a
 * word. Sources, cards, reactions, Instagram, imgbb and the Google Reviews scraper open a detail screen; Agoda and
 * HolidayCheck are switches that save as they are flipped; the sync interval is a stepper.
 */
export function FeedSettingsScreen() {
  return (
    <AccessGate title="Feed settings" backTo={APPS_ROUTE}>
      <Overview />
    </AccessGate>
  );
}

function Overview() {
  const query = useFeedSettings();
  return (
    <Frame
      testID="feed-settings-screen"
      title="Feed settings"
      large
      subtitle="Review sources, cards and reactions"
      backTo={APPS_ROUTE}
      onRefresh={() => query.refetch()}
    >
      <QueryBody query={query} title="feed settings" rows={6}>
        {(settings) => <OverviewContent settings={settings} />}
      </QueryBody>
    </Frame>
  );
}

function sourcePills(settings: FeedSettings, slug: SourceSlug): StatusPill[] {
  const state = readSource(settings, slug);
  const pills: StatusPill[] = [];
  if (state.enabled !== null) pills.push(onOffPill(state.enabled));
  pills.push(keyPill(state.keyConfigured, state.enabled === true || state.enabled === null));
  return pills;
}

function instagramPills(settings: FeedSettings): StatusPill[] {
  const { configured, token_expires_at } = settings.instagram;
  const pills: StatusPill[] = [keyPill(configured, true)];
  if (configured) {
    const expiry = expiryOf(token_expires_at);
    const words = expiryWords(expiry);
    if (words && (expiry.state === 'soon' || expiry.state === 'expired')) {
      pills.push({ label: words, icon: expiry.state === 'expired' ? 'alert' : 'clock', tone: expiry.state === 'expired' ? 'danger' : 'coral' });
    }
  }
  return pills;
}

function OverviewContent({ settings }: { settings: FeedSettings }) {
  const client = useSettingsClient();
  const online = useIsOnline();
  const externalQueue = useSaveQueue('external');
  const intervalQueue = useSaveQueue('interval');

  /**
   * Agoda and HolidayCheck: every save sends all three scraped switches, with the one change (FSET-06). The queue is the
   * one the Booking.com screen uses for its scraped switch, so a save there waits for this one and reads its answer.
   */
  const saveExternal = (change: Partial<FeedSettings['sources']['external']>) =>
    externalQueue(async () => {
      const current = readSettings(client)?.sources.external ?? settings.sources.external;
      const block = await putExternalReviews(externalBody(current, change));
      patchSettings(client, (s) => ({ ...s, sources: { ...s.sources, external: block } }));
    });

  const saveInterval = (minutes: number) =>
    intervalQueue(async () => {
      const general = await putSyncInterval(minutes);
      patchSettings(client, (s) => ({ ...s, general }));
    });

  const { cards, reactions, imgbb, google_reviews: scraper, general, sources } = settings;
  const cardsOn = cards.activity_in_feed || cards.activity_in_quick_actions;

  return (
    <>
      <Group>
        <Section title="REVIEW SOURCES" variant="small">
          <Card>
            {DETAIL_SOURCES.map((slug) => {
              const config = SOURCE_CONFIGS[slug];
              return (
                <SourceRow
                  key={slug}
                  testID={`source-row-${slug}`}
                  icon={config.icon}
                  title={config.title}
                  subtitle={config.rowSubtitle}
                  pills={sourcePills(settings, slug)}
                  onPress={() => open(slug)}
                />
              );
            })}
            <AutoSaveSwitchRow
              testID="switch-agoda"
              icon="building"
              title="Agoda"
              subtitle="Scraped reviews"
              value={sources.external.agoda_enabled}
              pills={[onOffPill(sources.external.agoda_enabled)]}
              disabled={!online}
              onSave={(next) => saveExternal({ agoda_enabled: next })}
            />
            <AutoSaveSwitchRow
              testID="switch-holidaycheck"
              icon="sun"
              title="HolidayCheck"
              subtitle="Scraped reviews"
              value={sources.external.holidaycheck_enabled}
              pills={[onOffPill(sources.external.holidaycheck_enabled)]}
              disabled={!online}
              onSave={(next) => saveExternal({ holidaycheck_enabled: next })}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="FEED" variant="small">
          <Card>
            <SourceRow
              testID="source-row-cards"
              icon="board"
              title="Review cards"
              subtitle="Activity cards in the feed and in Quick Actions"
              pills={[onOffPill(cardsOn)]}
              onPress={() => open('cards')}
            />
            <SourceRow
              testID="source-row-reactions"
              icon="heart"
              title="Reactions"
              subtitle="Likes on posts, reviews, trips and more"
              pills={[onOffPill(reactions.enabled)]}
              onPress={() => open('reactions')}
            />
            <IntervalRow minutes={general.sync_interval} disabled={!online} onSave={saveInterval} />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="MEDIA" variant="small">
          <Card>
            <SourceRow
              testID="source-row-instagram"
              icon="camera"
              title="Instagram"
              subtitle="Access token and posts"
              pills={instagramPills(settings)}
              onPress={() => open('instagram')}
            />
            <SourceRow
              testID="source-row-imgbb"
              icon={SOURCE_CONFIGS.imgbb.icon}
              title={SOURCE_CONFIGS.imgbb.title}
              subtitle={SOURCE_CONFIGS.imgbb.rowSubtitle}
              pills={[keyPill(imgbb.key_configured, true)]}
              onPress={() => open('imgbb')}
            />
          </Card>
        </Section>
      </Group>

      <Group footer="Changes apply to the website and to CoraFlow, for everyone.">
        <Section title="IMPORT" variant="small">
          <Card>
            <SourceRow
              testID="source-row-google-reviews"
              icon="starbubble"
              title="Google Reviews scraper"
              subtitle="Import token and switch"
              pills={[onOffPill(scraper.enabled), keyPill(scraper.token_configured, scraper.enabled)]}
              onPress={() => open('google-reviews')}
            />
          </Card>
        </Section>
      </Group>
    </>
  );
}

interface IntervalRowProps {
  /** What the server holds, in minutes. */
  minutes: number;
  disabled: boolean;
  onSave: (minutes: number) => Promise<unknown>;
}

/**
 * The sync interval: a stepper from 5 minutes up, in steps of 5 (FSET-10). The number is saved a moment after the last tap,
 * so a run of taps is one request; leaving the screen in that moment saves it at once. While it saves the row shows a
 * spinner and then "Saved"; a failure puts the server's number back with an error haptic and a toast.
 */
function IntervalRow({ minutes, disabled, onSave }: IntervalRowProps) {
  const { space } = useTheme();
  const [draft, setDraft] = useState<number | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const mounted = useRef(true);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tick = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The number waiting to be saved, or null. */
  const waiting = useRef<number | null>(null);
  /** How many saves have been sent and not yet answered. */
  const inFlight = useRef(0);
  const saveRef = useRef(onSave);
  useEffect(() => {
    saveRef.current = onSave;
  });

  /**
   * Sends one number. When its answer comes, the row shows the server's number and "Saved" only if nothing newer is on its
   * way (no number waiting for the pause, no later save still running); otherwise it keeps the newer number and the spinner.
   */
  const run = async (value: number) => {
    waiting.current = null;
    inFlight.current += 1;
    if (mounted.current) setStatus('saving');
    try {
      await saveRef.current(value);
      inFlight.current -= 1;
      if (!mounted.current || waiting.current !== null || inFlight.current > 0) return;
      setDraft(null);
      setStatus('saved');
      tick.current = setTimeout(() => {
        if (mounted.current) setStatus('idle');
      }, SAVED_TICK_MS);
    } catch (error) {
      inFlight.current -= 1;
      haptic('error');
      toast({ message: switchFailureMessage(error), tone: 'danger' });
      if (!mounted.current || waiting.current !== null || inFlight.current > 0) return;
      setDraft(null);
      setStatus('idle');
    }
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (debounce.current !== null) clearTimeout(debounce.current);
      if (tick.current !== null) clearTimeout(tick.current);
      // A number that was changed but not yet sent is sent now, so leaving the screen does not lose it.
      if (waiting.current !== null) void run(waiting.current);
    };
  }, []);

  const change = (next: number) => {
    if (debounce.current !== null) clearTimeout(debounce.current);
    if (tick.current !== null) clearTimeout(tick.current);
    setDraft(next);
    // A save still running keeps its spinner; only a "Saved" tick from an earlier save is cleared.
    if (inFlight.current === 0) setStatus('idle');
    waiting.current = next;
    debounce.current = setTimeout(() => void run(next), INTERVAL_DEBOUNCE_MS);
  };

  const shown = draft ?? minutes;

  return (
    <View
      testID="interval-row"
      style={rowStyle(space)}
    >
      <IconCircle icon="refresh" />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">Sync interval</Text>
        <Text role="caption" tone="muted" testID="interval-value">
          {`Every ${shown} minutes`}
        </Text>
      </View>
      <SaveMark status={status} />
      <Stepper
        value={shown}
        onChange={change}
        min={MIN_SYNC_INTERVAL}
        max={MAX_SYNC_INTERVAL}
        step={INTERVAL_STEP}
        label="Sync interval"
        disabled={disabled}
      />
    </View>
  );
}
