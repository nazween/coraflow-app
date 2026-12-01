import React from 'react';
import { StyleSheet, View } from 'react-native';

import { money } from '@/lib/format';
import { Banner, Button, Card, CountUp, Gauge, Skeleton, Text, useTheme } from '@/ui';

import { LIMIT_BUTTON, NO_LIMIT_LINE } from '../copy';
import { bannerOf, daysLeftIn, gaugeLabel, legendOf, readLimit, syncedLine } from '../ledgerMath';
import { BANNER_DELAY_MS, BANNER_FADE_MS } from '../motion';
import type { LedgerLimit } from '../types';
import { FadeInView } from './FadeInView';

/** What the hero card draws. The first paint has only the total and the limit; the full ledger adds the split and the sync time. */
export interface HeroData {
  total: number;
  limit: Pick<LedgerLimit, 'enabled' | 'limit'>;
  freedomShopTotal?: number;
  otherOutletsTotal?: number;
  lastSyncedAt?: string | null;
}

export interface HeroCardProps {
  /** Undefined while nothing is known yet: the skeleton, with the real footprint of the card. */
  data: HeroData | undefined;
  /** The period shown, "YYYY-MM": the banner counts the days left in it when it is the running one. */
  month: string;
  /** The clock in epoch milliseconds (tests pass one). Default: the real clock. */
  now?: number;
  /** Opens the limit sheet (the "Limit" button of the no-limit line). */
  onSetLimit: () => void;
  /** The Limit button is off while the phone has no connection (the write is online only). */
  limitDisabled?: boolean;
  /** A ref to the inline Limit button, so the limit sheet can give screen reader focus back to it when it closes. */
  limitRef?: React.Ref<View>;
}

const formatAmount = (value: number) => money(value);

/**
 * The hero card of the person's own ledger (ADDITIONS.md 6.3): "Spent this period", the amount counting up in 52 pt Quiche Sans, the
 * gauge against the person's own limit with a legend in words, a banner at the warn and over tones, the Freedom Shop and other
 * outlets split, and when the sync agent last wrote. Without a limit the gauge, the legend and the banner give way to one line and a
 * Limit button. The copy always says "your limit", never "credit".
 */
export function HeroCard({ data, month, now, onSetLimit, limitDisabled = false, limitRef }: HeroCardProps) {
  const { color, space } = useTheme();
  if (!data) return <HeroSkeleton />;

  const reading = readLimit(data.total, data.limit);
  const legend = legendOf(reading);
  const banner = bannerOf(reading, daysLeftIn(month, now));
  const showSplit = data.freedomShopTotal !== undefined && data.otherOutletsTotal !== undefined && reading.totalCents > 0;
  const synced = data.lastSyncedAt === undefined ? '' : syncedLine(data.lastSyncedAt, now);

  return (
    <Card padded testID="ledger-hero" style={{ marginBottom: space.xxl }}>
      <Text role="caption" tone="muted" testID="ledger-hero-eyebrow">
        Spent this period
      </Text>
      <CountUp
        testID="ledger-amount"
        role="numeralXL"
        value={data.total}
        format={formatAmount}
        style={{ marginTop: 6, marginBottom: space.md + 2 }}
      />

      {reading.hasLimit && legend ? (
        <>
          <Gauge
            testID="ledger-gauge"
            value={reading.totalCents}
            max={reading.limitCents}
            accessibilityLabel={gaugeLabel(reading)}
          />
          <View style={styles.legend} testID="ledger-legend">
            <Text role="subhead" tone="lagoon" tabular style={styles.legendText} testID="ledger-legend-left">
              {legend.left}
            </Text>
            <Text role="subhead" tone="lagoon" tabular style={styles.legendRight} testID="ledger-legend-right">
              {legend.right}
            </Text>
          </View>
          {banner ? (
            // The banner fades in once the gauge has moved into place (ADDITIONS.md 6.5). Under Reduce Motion the gauge is already
            // there, so the fade starts at once.
            <FadeInView delayMs={BANNER_DELAY_MS} durationMs={BANNER_FADE_MS} testID="ledger-banner-arrive" style={{ marginTop: space.md + 2 }}>
              <Banner testID="ledger-banner" tone={banner.tone} title={banner.title} message={banner.message} icon="alert" />
            </FadeInView>
          ) : null}
        </>
      ) : (
        <View style={styles.noLimit} testID="ledger-no-limit">
          <Text role="subhead" tone="muted" style={styles.noLimitText}>
            {NO_LIMIT_LINE}
          </Text>
          <Button
            ref={limitRef}
            testID="ledger-set-limit"
            label={LIMIT_BUTTON}
            variant="tinted"
            size="sm"
            disabled={limitDisabled}
            accessibilityLabel="Set a limit"
            onPress={onSetLimit}
          />
        </View>
      )}

      {showSplit ? (
        <View
          testID="ledger-split"
          style={[styles.split, { borderTopColor: color.sep, marginTop: space.md + 2, paddingTop: space.md }]}
        >
          <View style={styles.splitCell} accessible accessibilityLabel={`Freedom Shop, ${money(data.freedomShopTotal)}`}>
            <Text role="caption" tone="muted">
              Freedom Shop
            </Text>
            <Text role="body" tabular testID="ledger-split-shop">
              {money(data.freedomShopTotal)}
            </Text>
          </View>
          <View style={styles.splitCell} accessible accessibilityLabel={`Other outlets, ${money(data.otherOutletsTotal)}`}>
            <Text role="caption" tone="muted">
              Other outlets
            </Text>
            <Text role="body" tabular testID="ledger-split-other">
              {money(data.otherOutletsTotal)}
            </Text>
          </View>
        </View>
      ) : null}

      {synced !== '' ? (
        <Text role="caption" tone="muted" testID="ledger-synced" style={{ marginTop: space.sm + 2 }}>
          {synced}
        </Text>
      ) : null}
    </Card>
  );
}

/** The card while loading: the amount (150 x 52), the gauge track alone, the legend (180 x 14), as the mockup's loading state. */
export function HeroSkeleton() {
  const { color, space } = useTheme();
  return (
    <Card
      padded
      testID="ledger-hero-skeleton"
      style={{ marginBottom: space.xxl }}
      accessible
      accessibilityLabel="Loading your ledger"
    >
      <Text role="caption" tone="muted">
        Spent this period
      </Text>
      <View style={{ marginTop: 6, marginBottom: space.md + 2 }}>
        <Skeleton width={150} height={52} />
      </View>
      <View style={[styles.track, { backgroundColor: color.fill2 }]} />
      <View style={{ marginTop: space.sm + 2 }}>
        <Skeleton width={180} height={14} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  legend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 10,
  },
  legendText: { flexShrink: 1 },
  legendRight: { flexShrink: 0, textAlign: 'right' },
  noLimit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  noLimitText: { flex: 1 },
  split: {
    flexDirection: 'row',
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  splitCell: { flex: 1 },
  track: { height: 12, borderRadius: 6 },
});
