import React from 'react';
import { View } from 'react-native';

import { Card, CountUp, Skeleton, Text, useTheme } from '@/ui';

import { MISSING } from '../format';
import type { Occupancy } from '../schemas';

export interface OccupancyCardProps {
  /** The occupancy of the day; undefined while it loads or when it could not be loaded. */
  occupancy: Occupancy | undefined;
  loading?: boolean;
  /** The portal could not get the occupancy. The guest list may still be shown. */
  failed?: boolean;
}

interface StatProps {
  testID: string;
  label: string;
  value: number | null;
  format?: (n: number) => string;
  big?: boolean;
}

/** A label over a number that counts up to its value, or "—" when the remote did not send it. */
function Stat({ testID, label, value, format, big = false }: StatProps) {
  const role = big ? 'numeralL' : 'title2';
  return (
    <View style={{ flex: big ? 0 : 1 }}>
      <Text role="caption" tone="muted">
        {label}
      </Text>
      {value === null ? (
        <Text testID={testID} role={role} tone="muted" accessibilityLabel={`${label}: not known`}>
          {MISSING}
        </Text>
      ) : (
        <CountUp
          testID={testID}
          role={role}
          value={value}
          format={format}
          accessibilityLabel={`${label}: ${format ? format(value) : value}`}
        />
      )}
    </View>
  );
}

/**
 * The occupancy of the day in one card: the percentage large, then rooms, adults and children, each counting up to its number.
 * While the numbers load it keeps its footprint as a skeleton; when they cannot be loaded it says so in one line.
 */
export function OccupancyCard({ occupancy, loading = false, failed = false }: OccupancyCardProps) {
  const { space, radius } = useTheme();

  if (loading && occupancy === undefined) {
    return (
      <Card padded testID="guest-id-occupancy-loading">
        <View style={{ gap: space.sm }}>
          <Skeleton width={96} height={14} />
          <Skeleton width={140} height={40} radius={radius.segThumb} />
          <Skeleton height={20} />
        </View>
      </Card>
    );
  }

  if (occupancy === undefined) {
    return (
      <Card padded testID="guest-id-occupancy-failed">
        <Text role="subhead" tone="muted">
          {failed ? "Occupancy isn't available right now." : 'No occupancy for this day.'}
        </Text>
      </Card>
    );
  }

  const percentDecimals = occupancy.percent !== null && !Number.isInteger(occupancy.percent) ? 1 : 0;
  const roomsLine = occupancy.rooms === null ? null : `${occupancy.rooms} of ${occupancy.total ?? MISSING} rooms occupied`;

  return (
    <Card padded testID="guest-id-occupancy">
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.md }}>
          <Stat
            testID="guest-id-occupancy-percent"
            label="Occupancy"
            value={occupancy.percent}
            format={(n) => `${n.toFixed(percentDecimals)}%`}
            big
          />
          {roomsLine ? (
            <Text role="subhead" tone="muted" testID="guest-id-occupancy-rooms" style={{ flexShrink: 1, textAlign: 'right' }}>
              {roomsLine}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          <Stat testID="guest-id-occupancy-adults" label="Adults" value={occupancy.adults} />
          <Stat testID="guest-id-occupancy-children" label="Children" value={occupancy.children} />
        </View>
      </View>
    </Card>
  );
}
