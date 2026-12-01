import React from 'react';
import { View } from 'react-native';

import { Card, CountUp, LinkButton, Pill, Skeleton, Text, useTheme } from '@/ui';

import { topFlags, type FlagInfo, type Stats } from '../schemas';

export interface StatsHeaderProps {
  stats: Stats | undefined;
  /** The catalog's flags: the words of the three most-granted flags. */
  flags: readonly FlagInfo[];
  /** The first answer is still on its way. */
  loading?: boolean;
  /** The stats could not be read and nothing was kept: the card says so, with "Try again". */
  failed?: boolean;
  onRetry?: () => void;
  testID?: string;
}

/**
 * The head of the Permissions list: how many people there are, as a numeral that counts up to the number, and the three
 * permissions that most people hold ("Feed posting 14"). Each pill carries an icon and a word, and the numbers are the server's
 * own `stats` answer, so they follow every write (the screen refreshes them after one).
 */
export function StatsHeader({ stats, flags, loading = false, failed = false, onRetry, testID = 'permissions-stats' }: StatsHeaderProps) {
  const { space } = useTheme();
  const top = topFlags(stats, flags);

  if (stats === undefined) {
    return (
      <Card padded testID={testID}>
        {failed ? (
          <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
            <Text role="subhead" tone="muted">
              Couldn&apos;t load the numbers.
            </Text>
            {onRetry ? <LinkButton label="Try again" size="sm" onPress={onRetry} /> : null}
          </View>
        ) : (
          <View testID={`${testID}-loading`} accessible accessibilityRole="progressbar" accessibilityLabel="Loading" accessibilityState={{ busy: loading }} style={{ gap: space.sm }}>
            <Skeleton width={96} height={40} />
            <Skeleton width="60%" height={14} />
          </View>
        )}
      </Card>
    );
  }

  return (
    <Card padded testID={testID}>
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
          <CountUp value={stats.total} testID={`${testID}-total`} accessibilityLabel={`${stats.total} people`} />
          <Text role="subhead" tone="muted">
            {stats.total === 1 ? 'person' : 'people'}
          </Text>
        </View>
        {top.length > 0 ? (
          <View style={{ gap: space.sm }}>
            <Text role="caption" tone="muted" accessibilityRole="header">
              Most granted
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {top.map((flag) => (
                <Pill
                  key={flag.key}
                  testID={`${testID}-flag-${flag.key}`}
                  tone="lagoon"
                  icon="key"
                  label={`${flag.label} ${flag.count}`}
                  accessibilityLabel={`${flag.label}, ${flag.count} ${flag.count === 1 ? 'person' : 'people'}`}
                />
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </Card>
  );
}
