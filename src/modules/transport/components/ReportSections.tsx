/**
 * The blocks of the transport report and of the settings: the departments of a month as a chart with its table, the months as a
 * chart with its table, and the history of the price per litre. They only read what the server sent: every figure is the server's
 * (`report.ts` sorts and formats it).
 */
import React, { useMemo } from 'react';

import { BarChart, LineChart, type ChartTone } from '@/features/opskit';
import { Card, Group, Row, Section, Text, useTheme } from '@/ui';

import { monthTitle } from '../api';
import { price } from '../format';
import {
  departmentFacts,
  departmentPoints,
  departmentTable,
  measureText,
  measureTitle,
  monthFacts,
  monthPoints,
  monthRows,
  priceDay,
  pricePoints,
  priceRows,
  totalsOf,
  tripsText,
} from '../report';
import type { Measure } from '../report';
import type { DepartmentStat, FuelPrice, MonthSummary } from '../schemas';

/** What a chart with nothing to draw says. */
export const NO_TRIPS_TEXT = 'No trips this month';
export const NO_PRICES_TEXT = 'No price has been set yet';

/** The colour of the bars: sky for a count of trips, lagoon for money. Coral stays the one primary action of a screen. */
const inkFor = (measure: Measure): ChartTone => (measure === 'cost' ? 'lagoon' : 'sky');

/** The figure a row shows on the right, as a screen reader says it: "2 trips" or "$87.00 in fuel". */
function spokenFigure(measure: Measure, row: { trips: number; cost: number }): string {
  return measure === 'trips' ? tripsText(row.trips) || 'no trips' : row.cost > 0 ? `${measureText('cost', row.cost)} in fuel` : 'no cost';
}

const count = (rows: readonly unknown[], one: string, many: string) => (rows.length > 0 ? `${rows.length} ${rows.length === 1 ? one : many}` : undefined);

/**
 * The departments of the month (TRN-10): a bar for each department, the biggest first, and under it the table in the same order,
 * ending with the totals. Both follow the measure: how many trips there were, or what they cost.
 */
export function DepartmentSection({ stats, measure, testID }: { stats: Record<string, DepartmentStat>; measure: Measure; testID: string }) {
  const { space } = useTheme();
  const rows = useMemo(() => departmentTable(stats, measure), [stats, measure]);
  const points = useMemo(() => departmentPoints(stats, measure), [stats, measure]);
  const total = totalsOf(rows);
  const format = (value: number) => measureText(measure, value);
  const ink = inkFor(measure);

  return (
    <Group>
      <Section title="By department" aside={count(rows, 'department', 'departments')}>
        <Card padded testID={`${testID}-departments-card`}>
          <BarChart
            testID={`${testID}-departments-chart`}
            title={measureTitle(measure, 'department')}
            data={points}
            horizontal
            formatValue={format}
            tone={ink}
            emptyText={NO_TRIPS_TEXT}
          />
        </Card>
        {rows.length > 0 ? (
          <Card testID={`${testID}-departments-table`} style={{ marginTop: space.md }}>
            {rows.map((row) => (
              <Row
                key={row.department}
                testID={`${testID}-department-${row.department}`}
                title={row.department}
                subtitle={departmentFacts(row, measure)}
                value={format(row[measure])}
                accessibilityLabel={`${row.department}, ${spokenFigure(measure, row)}, ${departmentFacts(row, measure)}`}
              />
            ))}
            <Row
              testID={`${testID}-departments-total`}
              title="Total"
              subtitle={departmentFacts(total, measure)}
              value={format(total[measure])}
              accessibilityLabel={`Total, ${spokenFigure(measure, total)}, ${departmentFacts(total, measure)}`}
            />
          </Card>
        ) : (
          <Card padded testID={`${testID}-departments-table`} style={{ marginTop: space.md }}>
            <Text role="callout" tone="muted">
              {NO_TRIPS_TEXT}
            </Text>
          </Card>
        )}
      </Section>
    </Group>
  );
}

/**
 * The summary by month: a bar for each month of the log, oldest first from the left, and under it the same months, newest first.
 * It follows the measure too.
 */
export function MonthsSection({ summary, measure, testID }: { summary: Record<string, MonthSummary>; measure: Measure; testID: string }) {
  const { space } = useTheme();
  const rows = useMemo(() => monthRows(summary), [summary]);
  const points = useMemo(() => monthPoints(summary, measure), [summary, measure]);
  const format = (value: number) => measureText(measure, value);
  const ink = inkFor(measure);

  return (
    <Group footer="Every month of the log, whatever month is shown above.">
      <Section title="By month" aside={count(rows, 'month', 'months')}>
        <Card padded testID={`${testID}-months-card`}>
          <BarChart testID={`${testID}-months-chart`} title={measureTitle(measure, 'month')} data={points} formatValue={format} tone={ink} emptyText="No months to show" />
        </Card>
        {rows.length > 0 ? (
          <Card testID={`${testID}-months-table`} style={{ marginTop: space.md }}>
            {rows.map((row) => (
              <Row
                key={row.month}
                testID={`${testID}-month-${row.month}`}
                title={monthTitle(row.month)}
                subtitle={monthFacts(row, measure)}
                value={format(row[measure])}
                accessibilityLabel={`${monthTitle(row.month)}, ${spokenFigure(measure, row)}, ${monthFacts(row, measure)}`}
              />
            ))}
          </Card>
        ) : null}
      </Section>
    </Group>
  );
}

/**
 * The history of the price per litre: a line through every change, from the oldest to the newest, and the list of the changes with
 * the price now on top. A new price in the settings adds a point dated today.
 */
export function FuelCostHistory({ history, testID }: { history: readonly FuelPrice[]; testID: string }) {
  const { space } = useTheme();
  const points = useMemo(() => pricePoints(history), [history]);
  const rows = useMemo(() => priceRows(history), [history]);
  const now = rows[0];

  return (
    <Group footer="A new price applies to trips logged after it. Trips already logged keep the price of their day.">
      <Section title="Fuel cost history" aside={now ? `Now ${price(now.cost)}` : undefined}>
        <Card padded testID={`${testID}-history-card`}>
          <LineChart testID={`${testID}-history-chart`} title="Price per litre" data={points} formatValue={price} tone="teal" emptyText={NO_PRICES_TEXT} />
        </Card>
        {rows.length > 0 ? (
          <Card testID={`${testID}-history`} style={{ marginTop: space.md }}>
            {rows.map((entry, index) => (
              <Row
                key={`${entry.date ?? 'unknown'}-${index}`}
                testID={`${testID}-price-${entry.date ?? 'unknown'}`}
                title={priceDay(entry)}
                subtitle={index === 0 ? 'The price now' : undefined}
                value={price(entry.cost)}
                accessibilityLabel={`${index === 0 ? 'The price now, ' : ''}${priceDay(entry)}, ${price(entry.cost)}`}
              />
            ))}
          </Card>
        ) : null}
      </Section>
    </Group>
  );
}
