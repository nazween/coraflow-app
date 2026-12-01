import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ExportButton, MonthStepper, StatGrid, currentMonth, type StatItem } from '@/features/opskit';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  Segmented,
  Skeleton,
  SkeletonRow,
  useTheme,
  type ErrorLike,
  type SegmentOption,
} from '@/ui';

import { exportDownload } from '../api';
import { DepartmentSection, FuelCostHistory, MonthsSection } from '../components/ReportSections';
import { dollars, numberText, price } from '../format';
import { useGoBack, isForbiddenError, monthOf, useTransportReport } from '../hooks';
import { MEASURES, departmentRows, firstMonth, isReportEmpty, totalsOf, type Measure } from '../report';

export interface ReportScreenProps {
  /** The `?month=YYYY-MM` of the route: the month to open on. The running month when it is missing or is not a month. */
  month?: string | string[] | undefined;
}

const OFFLINE: ErrorLike = { code: 'network' };

/** The two measures as the control that chooses one reads them. */
const MEASURE_OPTIONS: readonly SegmentOption[] = MEASURES;

const styles = StyleSheet.create({
  statCells: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
});

/**
 * `/m/transport/report` (TRN-10 and TRN-11): the report of one month. The month is stepped through at the top and the export
 * always takes the month shown. Under it: the totals, then (as trips or as cost, chosen once for the whole screen) the departments
 * of the month as a chart with their table, the price per litre over time, and every month of the log.
 *
 * Every figure is the server's. The screen sorts and formats what `GET /transport/report` answered.
 */
export function ReportScreen({ month: monthParam }: ReportScreenProps) {
  const { space } = useTheme();
  const inset = useMemo(() => ({ marginHorizontal: space.gutter }), [space.gutter]);
  const goBack = useGoBack();
  const online = useIsOnline();
  const canUse = useCan('transport.access');
  const running = useMemo(() => currentMonth(), []);
  const [chosen, setChosen] = useState<string>(() => monthOf(monthParam) ?? running);
  const [measure, setMeasure] = useState<Measure>('trips');

  const reportQuery = useTransportReport(chosen, canUse);
  const data = reportQuery.data;
  const forbidden = !canUse || (reportQuery.isError && isForbiddenError(reportQuery.error));
  // The workbook of the month shown: the server makes it, so it does not wait for the report on screen.
  const file = useMemo(() => exportDownload(chosen), [chosen]);

  const departments = useMemo(() => departmentRows(data?.department_stats), [data]);
  const people = totalsOf(departments);
  // The report may step back as far as the log goes, and not past the running month.
  const first = useMemo(() => firstMonth(data?.monthly_summary), [data]);
  const stats: StatItem[] = data
    ? [
        { label: 'Trips', value: data.total_trips },
        { label: 'Fuel used', value: people.fuel_used, unit: 'L', format: numberText },
        { label: 'Cost', value: data.total_cost, format: dollars },
        { label: 'Guests', value: people.guests },
        { label: 'Staff', value: people.staff },
        { label: 'Price per litre', value: data.current_fuel_cost, format: price },
      ]
    : [];

  // -------------------------------------------------------------------------------------------------------
  // The screen
  // -------------------------------------------------------------------------------------------------------

  const nav = <NavBar testID="transport-report-nav" title="Report" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;

  let body: React.ReactNode;
  if (forbidden) {
    body = <ForbiddenState testID="transport-report-forbidden" />;
  } else if (data === undefined) {
    if (reportQuery.isError)
      body = <ErrorState testID="transport-report-error" title="Couldn't load the report" error={reportQuery.error as ErrorLike} onRetry={() => void reportQuery.refetch()} retrying={reportQuery.isRefetching} />;
    else if (!online || reportQuery.fetchStatus === 'paused')
      body = <ErrorState testID="transport-report-error" title="Couldn't load the report" error={OFFLINE} onRetry={() => void reportQuery.refetch()} />;
    else body = <ReportSkeleton />;
  } else if (isReportEmpty(data)) {
    body = (
      <EmptyState
        testID="transport-report-empty"
        icon="chart"
        tone="sand"
        title="Nothing to report yet"
        message="No trips have been logged. The report fills in as trips are sent."
      />
    );
  } else {
    body = (
      <>
        {reportQuery.isError ? (
          <View style={inset}>
            <Banner
              testID="transport-report-stale"
              tone="warn"
              icon="alert"
              title="Couldn't refresh the report"
              message="This is the report as it was last loaded."
              action={{ label: 'Try again', onPress: () => void reportQuery.refetch(), loading: reportQuery.isRefetching }}
              style={{ marginBottom: space.md }}
            />
          </View>
        ) : null}

        <View style={inset}>
          <StatGrid testID="transport-report-stats" items={stats} />
        </View>

        <View style={[inset, { marginBottom: space.xxl }]}>
          <Segmented
            testID="transport-report-measure"
            accessibilityLabel="What the charts and the tables show"
            options={MEASURE_OPTIONS}
            value={measure}
            onChange={(value: string) => setMeasure(value as Measure)}
          />
        </View>

        <DepartmentSection stats={data.department_stats} measure={measure} testID="transport-report" />
        <FuelCostHistory history={data.fuel_cost_history} testID="transport-report" />
        <MonthsSection summary={data.monthly_summary} measure={measure} testID="transport-report" />
      </>
    );
  }

  return (
    <Screen
      testID="transport-report"
      navBar={nav}
      onRefresh={canUse ? () => reportQuery.refetch() : undefined}
      refreshing={reportQuery.isRefetching}
      contentContainerStyle={{ paddingTop: space.sm }}
    >
      {!online ? <OfflineBanner testID="transport-report-offline" status="offline" /> : null}
      <MonthStepper
        testID="transport-report-stepper"
        value={chosen}
        onChange={setChosen}
        min={first}
        max={running}
        caption={chosen === running ? 'This month' : undefined}
        style={[inset, { marginVertical: space.md }]}
      />
      {forbidden ? null : (
        <Group>
          <ExportButton
            testID="transport-export"
            label="Export to Excel"
            path={file.path}
            query={file.query}
            fileName={file.fileName}
            mime={file.mime}
            tone="secondary"
            size="md"
            block
          />
        </Group>
      )}
      {body}
    </Screen>
  );
}

/** The report while it loads: the six totals, the choice of measure, a chart card and the rows under it, each where the real one will be. */
function ReportSkeleton() {
  const { space } = useTheme();
  return (
    <View testID="transport-report-skeleton" accessible accessibilityLabel="Loading the report" style={{ marginHorizontal: space.gutter }}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.statCells}>
          <Skeleton height={88} radius={18} style={{ flex: 1 }} />
          <Skeleton height={88} radius={18} style={{ flex: 1 }} />
        </View>
      ))}
      <Skeleton height={36} radius={14} />
      <Skeleton height={210} radius={18} style={{ marginTop: space.xxl }} />
      <SkeletonRow testID="transport-report-skeleton-rows" count={4} leading="none" lines={2} card style={{ marginTop: space.md }} />
    </View>
  );
}
