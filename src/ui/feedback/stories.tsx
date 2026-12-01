/**
 * Gallery entries for the feedback components. The dev gallery (F-APP-11) lists every stories array; each story
 * renders inside the gallery's ThemeProvider, so it shows in light and dark.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Spinner, Text } from '@/ui/primitives';
import type { Story } from '@/ui/primitives/stories';
import { useTheme } from '@/ui/theme';

import { Banner } from './Banner';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { ForbiddenState } from './ForbiddenState';
import { OfflineBanner, type ConnectionStatus } from './OfflineBanner';
import { ProgressBar } from './ProgressBar';
import { Skeleton } from './Skeleton';
import { SkeletonRow } from './SkeletonRow';

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm, marginBottom: theme.space.xl }}>
      <Text role="caption" tone="muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

function BannerStory() {
  return (
    <View>
      <Block title="Tones: warn, danger, ok. An icon and words, never colour alone.">
        <Banner tone="warn" title="Near your limit" message="You have used 80 percent of this month." />
        <Banner tone="danger" title="The last reset didn't go through" message="Try again in a minute." />
        <Banner tone="ok" title="WiFi code reset" message="Your new code is ready." />
      </Block>
      <Block title="With an action, and as a button">
        <Banner tone="danger" title="Couldn't load your ledger" action={{ label: 'Try again', onPress: () => undefined }} />
        <Banner tone="warn" title="Offline" message="Tap to try again" icon="cloud-off" onPress={() => undefined} />
        <Banner tone="warn" title="Sending 2 changes" busy />
      </Block>
    </View>
  );
}

const STATUSES: ConnectionStatus[] = ['offline', 'syncing', 'synced', 'online'];

function OfflineBannerStory() {
  const [status, setStatus] = useState<ConnectionStatus>('offline');
  const [pending, setPending] = useState(3);
  return (
    <View>
      <Block title="Pick the state the shell would pass; the banner shows the pending count from the outbox">
        <View style={styles.row}>
          {STATUSES.map((name) => (
            <Button key={name} label={name} size="sm" variant={name === status ? 'primary' : 'secondary'} onPress={() => setStatus(name)} />
          ))}
        </View>
        <View style={styles.row}>
          <Button label="Fewer" size="sm" variant="tinted" onPress={() => setPending((n) => Math.max(0, n - 1))} />
          <Text>{pending} pending</Text>
          <Button label="More" size="sm" variant="tinted" onPress={() => setPending((n) => n + 1)} />
        </View>
      </Block>
      <OfflineBanner status={status} pendingCount={pending} asOf="09:12" onRetry={() => setStatus('syncing')} />
    </View>
  );
}

function SkeletonStory() {
  const theme = useTheme();
  return (
    <View>
      <Block title="Rows with the footprint of a real row (square, circle) on a card; the sweep is static under Reduce Motion">
        <SkeletonRow card count={2} />
        <SkeletonRow card count={2} leading="circle" />
      </Block>
      <Block title="Single placeholders">
        <View style={[styles.card, { backgroundColor: theme.color.card, borderRadius: theme.radius.card }]}>
          <Skeleton width={96} height={12} />
          <Skeleton width={64} height={36} />
          <Skeleton circle height={76} />
        </View>
      </Block>
    </View>
  );
}

function EmptyStory() {
  return (
    <View style={styles.stack}>
      <EmptyState title="All caught up" message="New exit passes from your team will appear here." />
      <EmptyState
        icon="wifi"
        tone="fill"
        title="No devices yet"
        message="Request a device and IT will review it."
        action={{ label: 'Request a device', onPress: () => undefined }}
      />
    </View>
  );
}

function ErrorStory() {
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!retrying) return undefined;
    const timer = setTimeout(() => setRetrying(false), 1500);
    return () => clearTimeout(timer);
  }, [retrying]);
  return (
    <View style={styles.stack}>
      <ErrorState
        title="Couldn't load WiFi access"
        error={{ code: 'network', status: 0, message: "Can't reach CoraFlow. Check your connection and try again." }}
        onRetry={() => setRetrying(true)}
        retrying={retrying}
      />
      <ErrorState title="Couldn't load your ledger" error={{ code: 'server_error', status: 500, message: 'Server error' }} onRetry={() => undefined} />
      <ErrorState title="Couldn't open this post" error={{ code: 'not_found', status: 404 }} />
    </View>
  );
}

function ForbiddenStory() {
  return (
    <View style={styles.stack}>
      <ForbiddenState />
      <ForbiddenState action={{ label: 'Go back', onPress: () => undefined }} />
    </View>
  );
}

function ProgressStory() {
  const [value, setValue] = useState(0.4);
  const theme = useTheme();
  return (
    <View>
      <Block title="Fill grows in 340 ms; pick a value">
        <ProgressBar value={value} accessibilityLabel="Rooms cleaned" valueText={`${Math.round(value * 20)} of 20 rooms`} />
        <View style={styles.row}>
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <Button key={v} label={`${v * 100}%`} size="sm" variant="tinted" onPress={() => setValue(v)} />
          ))}
        </View>
      </Block>
      <Block title="A thinner bar, as the widgets use">
        <ProgressBar value={0.7} height={6} />
      </Block>
      <Block title="Spinner: it keeps turning under Reduce Motion">
        <View style={styles.row}>
          <Spinner />
          <Spinner size={32} thickness={3} color={theme.color.skyInk} />
        </View>
      </Block>
    </View>
  );
}

export const stories: Story[] = [
  { id: 'feedback-banner', title: 'Banner', render: () => <BannerStory /> },
  { id: 'feedback-offline-banner', title: 'OfflineBanner', render: () => <OfflineBannerStory /> },
  { id: 'feedback-skeleton', title: 'Skeleton and SkeletonRow', render: () => <SkeletonStory /> },
  { id: 'feedback-empty-state', title: 'EmptyState', render: () => <EmptyStory /> },
  { id: 'feedback-error-state', title: 'ErrorState', render: () => <ErrorStory /> },
  { id: 'feedback-forbidden-state', title: 'ForbiddenState', render: () => <ForbiddenStory /> },
  { id: 'feedback-progress-bar', title: 'ProgressBar and Spinner', render: () => <ProgressStory /> },
];

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  stack: { gap: 16 },
  card: { padding: 16, gap: 12 },
});
