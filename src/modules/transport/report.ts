/**
 * The report of a month as plain functions (no React): the server's two maps (the departments of the month and the summary by
 * month) and its price history, turned into the rows of the tables and the points of the charts. The keys of the maps are data (a
 * department as it was typed on the trip, a month) and are never rewritten (`transport.md` of the portal).
 *
 * Everything the report counts or adds up is the server's own figure: these functions only sort, label and format them.
 */
import type { ChartPoint } from '@/features/opskit';
import { formatDate } from '@/lib/format';
import { formatCount } from '@/ui';

import { monthShortTitle } from './api';
import { dollars, litres, peopleText } from './format';
import type { DepartmentStat, FuelPrice, MonthSummary, TransportReport } from './schemas';

// ---------------------------------------------------------------------------------------------------------
// What the charts and the tables measure
// ---------------------------------------------------------------------------------------------------------

/** What a chart or a table of the report shows: how many trips there were, or what they cost. */
export type Measure = 'trips' | 'cost';

/** The two measures, for the control that chooses one. */
export const MEASURES: readonly { value: Measure; label: string }[] = [
  { value: 'trips', label: 'Trips' },
  { value: 'cost', label: 'Cost' },
];

/** "Trips by department", "Cost by month": what a chart shows. */
export function measureTitle(measure: Measure, over: 'department' | 'month'): string {
  return `${measure === 'trips' ? 'Trips' : 'Cost'} by ${over}`;
}

/** A number of trips as a count, a cost as money. */
export function measureText(measure: Measure, value: number): string {
  return measure === 'trips' ? formatCount(value) : dollars(value);
}

/** The rows with the biggest value of the measure first. Where the measure is the same the order of the list is kept. */
export function sortFor<T>(rows: readonly T[], measure: Measure, valueOf: (row: T, measure: Measure) => number): T[] {
  return [...rows].sort((a, b) => valueOf(b, measure) - valueOf(a, measure));
}

// ---------------------------------------------------------------------------------------------------------
// The departments of the month
// ---------------------------------------------------------------------------------------------------------

/** One department of the month asked for. `department` is the key of the server's map ("Unassigned" for a trip with none). */
export interface DepartmentRow {
  department: string;
  trips: number;
  fuel_used: number;
  cost: number;
  guests: number;
  staff: number;
}

/** Every department under the name it was typed with, in the order of the server's map. Empty for a map that is empty or missing. */
export function departmentRows(stats: Record<string, DepartmentStat> | null | undefined): DepartmentRow[] {
  if (!stats || typeof stats !== 'object') return [];
  return Object.keys(stats).map((department) => {
    const stat = stats[department];
    return {
      department,
      trips: stat?.trips ?? 0,
      fuel_used: stat?.fuel_used ?? 0,
      cost: stat?.cost ?? 0,
      guests: stat?.guests ?? 0,
      staff: stat?.staff ?? 0,
    };
  });
}

/** The totals of the departments: what the tables end with. */
export function totalsOf(rows: readonly DepartmentRow[]): Omit<DepartmentRow, 'department'> {
  return rows.reduce(
    (total, row) => ({ trips: total.trips + row.trips, fuel_used: total.fuel_used + row.fuel_used, cost: total.cost + row.cost, guests: total.guests + row.guests, staff: total.staff + row.staff }),
    { trips: 0, fuel_used: 0, cost: 0, guests: 0, staff: 0 },
  );
}

const departmentValue = (row: DepartmentRow, measure: Measure) => row[measure];

/** The chart by department: the biggest first, each bar under its department. */
export function departmentPoints(stats: Record<string, DepartmentStat> | null | undefined, measure: Measure): ChartPoint[] {
  return sortFor(departmentRows(stats), measure, departmentValue).map((row) => ({ label: row.department, value: row[measure] }));
}

/** The table under the chart, in the chart's order. */
export function departmentTable(stats: Record<string, DepartmentStat> | null | undefined, measure: Measure): DepartmentRow[] {
  return sortFor(departmentRows(stats), measure, departmentValue);
}

// ---------------------------------------------------------------------------------------------------------
// The summary by month
// ---------------------------------------------------------------------------------------------------------

export interface MonthRow {
  /** "YYYY-MM". */
  month: string;
  trips: number;
  fuel_used: number;
  cost: number;
}

const isMonth = (value: string) => /^\d{4}-\d{2}$/.test(value);
const read = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** The months of the summary, newest first. A key that is not a month is left out. */
export function monthRows(summary: Record<string, MonthSummary> | null | undefined): MonthRow[] {
  if (!summary || typeof summary !== 'object') return [];
  return Object.keys(summary)
    .filter(isMonth)
    .sort()
    .reverse()
    .map((month) => ({ month, trips: read(summary[month]?.trips), fuel_used: read(summary[month]?.fuel_used), cost: read(summary[month]?.cost) }));
}

/** The oldest month of the summary, "YYYY-MM": where the report's stepper stops going back. Null when there is none. */
export function firstMonth(summary: Record<string, MonthSummary> | null | undefined): string | null {
  const rows = monthRows(summary);
  return rows.length > 0 ? rows[rows.length - 1].month : null;
}

/** The chart by month: oldest first, each bar under a short month name ("Sep 2026"). */
export function monthPoints(summary: Record<string, MonthSummary> | null | undefined, measure: Measure): ChartPoint[] {
  return monthRows(summary)
    .reverse()
    .map((row) => ({ label: monthShortTitle(row.month), value: row[measure] }));
}

// ---------------------------------------------------------------------------------------------------------
// The fuel cost history
// ---------------------------------------------------------------------------------------------------------

/** What a price whose date could not be read is called. */
export const UNKNOWN_DATE = 'Unknown date';

/** The chart of the price per litre: from the oldest change to the newest, each point under the day it took effect. */
export function pricePoints(history: readonly FuelPrice[]): ChartPoint[] {
  return history.map((price) => ({ label: price.date ? formatDate(price.date, { year: 'always' }) || UNKNOWN_DATE : UNKNOWN_DATE, value: price.cost }));
}

/** The history as a list, newest first, so the price now is the first row. */
export function priceRows(history: readonly FuelPrice[]): FuelPrice[] {
  return [...history].reverse();
}

/** The day a price took effect as a row shows it: "1 Oct 2026", or "Unknown date". */
export function priceDay(price: FuelPrice): string {
  return (price.date && formatDate(price.date, { year: 'always' })) || UNKNOWN_DATE;
}

// ---------------------------------------------------------------------------------------------------------
// Small lines under a figure
// ---------------------------------------------------------------------------------------------------------

/** What a row holds for its small line: litres, money, and people where there are any (a month has none). */
export interface Facts {
  fuel_used: number;
  cost: number;
  guests?: number;
  staff?: number;
}

/** "58 L · $87.00 · 14 guests · 3 staff": the other figures of a row as one small line, leaving out what is zero. */
export function factsText(facts: Facts): string {
  const people = facts.guests === undefined && facts.staff === undefined ? '' : peopleText(facts.guests ?? 0, facts.staff ?? 0);
  const parts = [facts.fuel_used > 0 ? litres(facts.fuel_used) : '', facts.cost > 0 ? dollars(facts.cost) : '', people].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(' · ') : 'No fuel used';
}

/** How many trips, in words: "1 trip", "4 trips", and nothing for none. */
export function tripsText(trips: number): string {
  return trips > 0 ? `${formatCount(trips)} ${trips === 1 ? 'trip' : 'trips'}` : '';
}

/** The litres of a row when it used any: nothing for none, so a line never ends in "0 L". */
const usedLitres = (fuel_used: number) => (fuel_used > 0 ? litres(fuel_used) : '');

/**
 * What the small line of a department reads: one department of the table, or the totals row under it (which has no name of its own).
 */
export type DepartmentFigures = Pick<DepartmentRow, 'trips' | 'fuel_used' | 'cost' | 'guests' | 'staff'> & { department?: string };

/** The small line under a department's figure: its other numbers, leaving out the one the value shows. */
export function departmentFacts(row: DepartmentFigures, measure: Measure): string {
  if (measure === 'trips') return factsText({ fuel_used: row.fuel_used, cost: row.cost, guests: row.guests, staff: row.staff });
  const parts = [tripsText(row.trips), usedLitres(row.fuel_used), peopleText(row.guests, row.staff)].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(' · ') : 'No cost';
}

/** The small line under a month's figure: a month has no people on it. */
export function monthFacts(row: MonthRow, measure: Measure): string {
  if (measure === 'trips') return factsText({ fuel_used: row.fuel_used, cost: row.cost });
  const parts = [tripsText(row.trips), usedLitres(row.fuel_used)].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(' · ') : 'No cost';
}

/** True when there is nothing to draw or to list: no department in the month, and no month with a trip or a litre. */
export function isReportEmpty(report: Pick<TransportReport, 'department_stats' | 'monthly_summary'>): boolean {
  return departmentRows(report.department_stats).length === 0 && monthRows(report.monthly_summary).every((row) => row.trips === 0 && row.fuel_used === 0 && row.cost === 0);
}
