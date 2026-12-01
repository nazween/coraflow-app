import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Banner, Button, Card, CountUp, LinkButton, Skeleton, Text, useTheme } from '@/ui';

import { fuelGaugeLabel, fuelReading, litres, numberText } from '../format';
import type { TransportMonth, TransportSettings } from '../schemas';
import { FuelGauge } from './FuelGauge';

/** Where the settings of the tank are for this card. */
export type TankState = 'loading' | 'ready' | 'failed';

export interface FuelHeroProps {
  /** The month as the server answered it. Undefined while it loads: the skeleton, with the real footprint of the card. */
  month: TransportMonth | undefined;
  settings: TransportSettings | undefined;
  tankState: TankState;
  /** Reads the settings again (the card could not draw the gauge). */
  onRetrySettings: () => void;
  /** Opens the transport settings, to set the tank size. */
  onSetTank: () => void;
}

const styles = StyleSheet.create({
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 2,
    marginTop: 6,
    marginBottom: 14,
  },
  legend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 10,
  },
  legendLeft: { flexShrink: 1 },
  legendRight: { flexShrink: 0, textAlign: 'right' },
  split: {
    flexDirection: 'row',
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 14,
    paddingTop: 12,
  },
  splitCell: { flex: 1 },
  unknown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 14,
    marginBottom: 4,
  },
});

/**
 * The hero card of the boat log (the shape of the City Ledger screen, ADDITIONS.md 6.3): "Fuel in the tank", the litres counting
 * up in the display face, the gauge against the tank plus its reserve with the tick on the reserve line, a legend in words, a
 * banner when the fuel is under the reserve, and the opening fuel with what was used. The server owns every number: the card only
 * reads them.
 */
export function FuelHero({ month, settings, tankState, onRetrySettings, onSetTank }: FuelHeroProps) {
  const { color, space } = useTheme();
  if (!month) return <FuelHeroSkeleton />;

  const current = month.current_fuel;
  const tank = settings?.tank_capacity ?? 0;
  const reserve = settings?.reserve_capacity ?? 0;
  const reading = settings ? fuelReading(current, tank, reserve) : null;
  const known = reading !== null && reading.capacity > 0;
  const spaceLeft = known ? Math.max(0, Math.round((reading.capacity - current) * 100) / 100) : 0;
  const line = reading?.underReserve ?? null;

  return (
    <Card padded testID="transport-hero" style={{ marginBottom: space.xxl }}>
      <Text role="caption" tone="muted" testID="transport-fuel-eyebrow">
        Fuel in the tank
      </Text>
      <View style={styles.amountRow}>
        <CountUp
          testID="transport-fuel-value"
          role="numeralXL"
          value={current}
          format={litres}
          accessibilityLabel={`${numberText(current)} litres`}
        />
        {known ? (
          <Text role="subhead" tone="muted" testID="transport-fuel-capacity">
            of {litres(reading.capacity)}
          </Text>
        ) : null}
      </View>

      {known && reading ? (
        <FuelGauge testID="transport-fuel-gauge" reading={reading} accessibilityLabel={fuelGaugeLabel(reading, current)} />
      ) : tankState === 'loading' ? (
        <Skeleton testID="transport-fuel-gauge-skeleton" height={12} radius={6} />
      ) : (
        <View testID="transport-tank-unknown" style={styles.unknown}>
          {/* The sentence is its own element and the button under it another, so a screen reader can reach the way out of this state. */}
          <Text
            role="subhead"
            tone="muted"
            style={{ flex: 1 }}
            accessible
            accessibilityLabel={tankState === 'failed' ? "The tank size didn't load." : 'The tank size is not set.'}
          >
            {tankState === 'failed' ? "The tank size didn't load, so the gauge can't be drawn." : 'The tank size is not set, so there is no gauge.'}
          </Text>
          {tankState === 'failed' ? (
            <LinkButton label="Try again" size="sm" onPress={onRetrySettings} testID="transport-tank-retry" />
          ) : (
            <Button label="Set the tank size" variant="tinted" size="sm" onPress={onSetTank} testID="transport-set-tank" />
          )}
        </View>
      )}

      {known && reading ? (
        <>
          <View style={styles.legend} testID="transport-fuel-legend">
            <Text role="subhead" tone="lagoon" tabular style={styles.legendLeft}>
              {reading.percent}% of the tank
            </Text>
            <View accessible accessibilityLabel={`Space left, ${litres(spaceLeft)}`}>
              <Text role="subhead" tone="lagoon" tabular style={styles.legendRight}>
                Space left {litres(spaceLeft)}
              </Text>
            </View>
          </View>
          {line !== null ? (
            <Banner
              testID="transport-fuel-low"
              tone="warn"
              icon="alert"
              title="Below the reserve"
              message={`${litres(current)} left. The reserve is ${litres(line)}. Refuel before the next run.`}
              style={{ marginTop: space.md + 2 }}
            />
          ) : null}
          <Text role="caption" tone="muted" testID="transport-tank-note" style={{ marginTop: 10 }}>
            {`Tank ${litres(tank)} · ${reserve > 0 ? `Reserve ${litres(reserve)}` : 'No reserve'}`}
          </Text>
        </>
      ) : null}

      <View style={[styles.split, { borderTopColor: color.sep, marginTop: space.md + 2, paddingTop: space.md }]}>
        <View style={styles.splitCell} accessible accessibilityLabel={`Opening fuel, ${litres(month.opening_fuel)}`}>
          <Text role="caption" tone="muted">
            Opening fuel
          </Text>
          <Text role="body" tabular testID="transport-opening-fuel">
            {litres(month.opening_fuel)}
          </Text>
        </View>
        <View style={styles.splitCell} accessible accessibilityLabel={`Used this month, ${litres(month.totals.fuel)}`}>
          <Text role="caption" tone="muted">
            Used this month
          </Text>
          <Text role="body" tabular testID="transport-fuel-used">
            {litres(month.totals.fuel)}
          </Text>
        </View>
      </View>
    </Card>
  );
}

/** The card while loading: the amount (150 x 52), the gauge track alone and the legend (220 x 16), as the mockup's loading state. */
export function FuelHeroSkeleton() {
  const { color, space } = useTheme();
  return (
    <Card padded testID="transport-hero-skeleton" accessibilityLabel="Loading the fuel" style={{ marginBottom: space.xxl }}>
      <Text role="caption" tone="muted">
        Fuel in the tank
      </Text>
      <View style={{ marginTop: 6, marginBottom: space.md + 2 }}>
        <Skeleton width={150} height={52} />
      </View>
      <View style={{ height: 12, borderRadius: 6, backgroundColor: color.fill2 }} />
      <View style={{ marginTop: 10, marginBottom: space.md }}>
        <Skeleton width={220} height={16} />
      </View>
    </Card>
  );
}
