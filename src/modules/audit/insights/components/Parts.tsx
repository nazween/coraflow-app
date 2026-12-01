/**
 * Shared pieces of the analytics, activity and settings screens: the frame, a load block, a chart with its list, and
 * a radio row. Charts are pictures, so a list under each one repeats the values as text.
 */
import React, { type ReactNode } from 'react';
import { View } from 'react-native';
import type { UseQueryResult } from '@tanstack/react-query';

import { BarChart, LineChart, type ChartPoint } from '@/features/opskit';
import { useIsOnline } from '@/lib/net';
import type { ApiPage, CursorPageMeta } from '@/lib/query';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  Icon,
  NavBar,
  OfflineBanner,
  PressableScale,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
  type IconName,
  type NavBarProps,
} from '@/ui';

import { zoneOf, type LegacyZone } from '../../dates';
import { isForbiddenError } from '../../core/hooks';

export function InsightFrame({
  title,
  testID,
  onBack,
  trailing,
  onRefresh,
  refreshing,
  children,
}: {
  title: string;
  testID: string;
  onBack: () => void;
  trailing?: NavBarProps['trailing'];
  onRefresh?: () => void | Promise<unknown>;
  refreshing?: boolean;
  children?: ReactNode;
}) {
  const online = useIsOnline();
  return (
    <Screen
      testID={testID}
      onRefresh={onRefresh}
      refreshing={refreshing}
      navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: onBack }} trailing={trailing} />}
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      {online ? null : <OfflineBanner testID={`${testID}-offline`} status="offline" />}
      {children}
    </Screen>
  );
}

function tzOf(meta: object): { tz?: unknown } {
  if (!('tz' in meta)) return {};
  return { tz: meta.tz };
}

function asError(error: unknown): ErrorLike {
  return typeof error === 'object' && error !== null ? (error as ErrorLike) : {};
}

/**
 * Loading, error and forbidden for one read. Cached data stays on screen when the phone is offline; the one offline
 * banner of the screen is drawn by InsightFrame, not by each block.
 */
export function LoadBlock<T, M extends object = CursorPageMeta>({
  query,
  title,
  testID,
  children,
}: {
  query: UseQueryResult<ApiPage<T, M>, Error>;
  title: string;
  testID: string;
  children: (data: T, zone: LegacyZone | undefined) => ReactNode;
}) {
  const page = query.data;
  if (page === undefined) {
    if (isForbiddenError(query.error)) return <ForbiddenState testID={`${testID}-forbidden`} />;
    if (query.isError) {
      return <ErrorState testID={`${testID}-error`} title={title} error={asError(query.error)} onRetry={() => void query.refetch()} retrying={query.isFetching && !query.isLoading} />;
    }
    return <SkeletonRow testID={`${testID}-loading`} count={4} card accessibilityLabel="Loading" />;
  }
  return <>{children(page.data, zoneOf(tzOf(page.meta)))}</>;
}

export function ChoiceRow({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID?: string }) {
  const { color } = useTheme();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{ minHeight: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
    >
      <Text style={{ flex: 1 }}>{label}</Text>
      {selected ? <Icon name="check" size={22} color={color.lagoon} /> : <View style={{ width: 22 }} />}
    </PressableScale>
  );
}

export interface ListedValue {
  key: string;
  title: string;
  subtitle?: string;
  value: string;
  label: string;
  /** Status icon beside the words, when the row has one (a section trend). */
  icon?: IconName;
}

/**
 * A bar or line chart, then the same values as a list. An empty series is an empty state: the chart is not drawn.
 */
export function ChartBlock({
  title,
  testID,
  emptyTitle,
  emptyMessage,
  points,
  kind,
  horizontal = false,
  formatValue,
  rows,
}: {
  title: string;
  testID: string;
  emptyTitle: string;
  emptyMessage?: string;
  points: readonly ChartPoint[];
  kind: 'bar' | 'line';
  horizontal?: boolean;
  formatValue?: (value: number) => string;
  rows: readonly ListedValue[];
}) {
  const { space } = useTheme();
  return (
    <Group testID={testID}>
      <Section title={title} variant="small" />
      {points.length === 0 ? (
        <EmptyState testID={`${testID}-empty`} icon="chart" title={emptyTitle} message={emptyMessage} />
      ) : (
        <>
          <Card padded>
            {kind === 'line' ? (
              <LineChart data={points} title={title} formatValue={formatValue} testID={`${testID}-chart`} />
            ) : (
              <BarChart data={points} title={title} horizontal={horizontal} formatValue={formatValue} testID={`${testID}-chart`} />
            )}
          </Card>
          <Card style={{ marginTop: space.md }}>
            {rows.map((row) => (
              <Row key={row.key} icon={row.icon} title={row.title} subtitle={row.subtitle} value={row.value} accessibilityLabel={row.label} />
            ))}
          </Card>
        </>
      )}
    </Group>
  );
}
