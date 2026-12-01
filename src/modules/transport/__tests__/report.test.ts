/**
 * The mappers of the report (report.ts): the server's two maps (the departments of a month, the summary by month) and its price
 * history, turned into the rows and the chart points the report and the settings show. The keys of the maps are data (a department
 * as it was typed, a month) and are never rewritten.
 */
import type { ChartPoint } from '@/features/opskit';

import {
  MEASURES,
  departmentFacts,
  departmentPoints,
  departmentRows,
  departmentTable,
  factsText,
  firstMonth,
  isReportEmpty,
  measureText,
  measureTitle,
  monthFacts,
  monthPoints,
  monthRows,
  pricePoints,
  priceRows,
  sortFor,
  totalsOf,
} from '../report';
import type { DepartmentStat, MonthSummary } from '../schemas';

const STATS: Record<string, DepartmentStat> = {
  'Front Office': { trips: 2, fuel_used: 58, cost: 87, guests: 14, staff: 3 },
  ENG: { trips: 3, fuel_used: 240, cost: 360, guests: 0, staff: 5 },
  Unassigned: { trips: 1, fuel_used: 0, cost: 0, guests: 0, staff: 0 },
  'Dive & Water sports': { trips: 4, fuel_used: 90, cost: 135, guests: 6, staff: 2 },
};

const SUMMARY: Record<string, MonthSummary> = {
  '2026-09': { trips: 4, fuel_used: 300, cost: 360 },
  '2026-11': { trips: 6, fuel_used: 388, cost: 582 },
  '2026-10': { trips: 1, fuel_used: 80, cost: 120 },
};

const HISTORY = [
  { date: '2026-06-01', cost: 1.2 },
  { date: '2026-10-01', cost: 1.5 },
  { date: null, cost: 1.75 },
];

describe('the departments of a month', () => {
  it('keeps every department under the name it was typed with, with its figures', () => {
    const rows = departmentRows(STATS);
    expect(rows.map((row) => row.department).sort()).toEqual(['Dive & Water sports', 'ENG', 'Front Office', 'Unassigned']);
    expect(rows.find((row) => row.department === 'Front Office')).toEqual({ department: 'Front Office', trips: 2, fuel_used: 58, cost: 87, guests: 14, staff: 3 });
  });

  it('are empty for a map that is empty or missing', () => {
    expect(departmentRows({})).toEqual([]);
    expect(departmentRows(null as unknown as Record<string, DepartmentStat>)).toEqual([]);
  });
});

describe('what the charts and the tables measure', () => {
  it('offers trips and cost, in that order', () => {
    expect(MEASURES).toEqual([
      { value: 'trips', label: 'Trips' },
      { value: 'cost', label: 'Cost' },
    ]);
    expect(measureTitle('trips', 'department')).toBe('Trips by department');
    expect(measureTitle('cost', 'department')).toBe('Cost by department');
    expect(measureTitle('cost', 'month')).toBe('Cost by month');
  });

  it('writes a number of trips as a count and a cost as money', () => {
    expect(measureText('trips', 2)).toBe('2');
    expect(measureText('trips', 12345)).toBe('12,345');
    expect(measureText('cost', 87)).toBe('$87.00');
    expect(measureText('cost', 1234.5)).toBe('$1,234.50');
  });
});

describe('sorting', () => {
  const valueOf = (row: { trips: number; cost: number }, measure: 'trips' | 'cost') => row[measure];

  it('puts the biggest first by the measure asked for, and keeps the order of the list where the measure is the same', () => {
    const rows = departmentRows(STATS);
    expect(sortFor(rows, 'trips', valueOf).map((row) => row.department)).toEqual(['Dive & Water sports', 'ENG', 'Front Office', 'Unassigned']);
    expect(sortFor(rows, 'cost', valueOf).map((row) => row.department)).toEqual(['ENG', 'Dive & Water sports', 'Front Office', 'Unassigned']);
  });

  it('leaves the list it was given as it was', () => {
    const rows = departmentRows(STATS);
    sortFor(rows, 'trips', valueOf);
    expect(rows.map((row) => row.department)).toEqual(['Front Office', 'ENG', 'Unassigned', 'Dive & Water sports']);
  });
});

describe('the chart points', () => {
  const byTrips: ChartPoint[] = departmentPoints(STATS, 'trips');
  const byCost: ChartPoint[] = departmentPoints(STATS, 'cost');

  it('by department: the biggest first, the department as its label and the measure as its value', () => {
    expect(byTrips).toEqual([
      { label: 'Dive & Water sports', value: 4 },
      { label: 'ENG', value: 3 },
      { label: 'Front Office', value: 2 },
      { label: 'Unassigned', value: 1 },
    ]);
    expect(byCost.map((point) => point.label)).toEqual(['ENG', 'Dive & Water sports', 'Front Office', 'Unassigned']);
    expect(byCost.map((point) => point.value)).toEqual([360, 135, 87, 0]);
  });

  it('by month: oldest first, the month written short, and only months there is something for', () => {
    expect(monthPoints(SUMMARY, 'trips')).toEqual([
      { label: 'Sep 2026', value: 4 },
      { label: 'Oct 2026', value: 1 },
      { label: 'Nov 2026', value: 6 },
    ]);
    expect(monthPoints(SUMMARY, 'cost').map((point) => point.value)).toEqual([360, 120, 582]);
  });

  it('are empty where the server sent nothing', () => {
    expect(departmentPoints({}, 'trips')).toEqual([]);
    expect(monthPoints({}, 'cost')).toEqual([]);
    expect(pricePoints([])).toEqual([]);
  });
});

describe('the tables', () => {
  it('lists the months newest first, with their figures', () => {
    expect(monthRows(SUMMARY)).toEqual([
      { month: '2026-11', trips: 6, fuel_used: 388, cost: 582 },
      { month: '2026-10', trips: 1, fuel_used: 80, cost: 120 },
      { month: '2026-09', trips: 4, fuel_used: 300, cost: 360 },
    ]);
    expect(monthRows({})).toEqual([]);
    // A key that is not a month is not a month of the log.
    expect(monthRows({ total: { trips: 9, fuel_used: 9, cost: 9 }, ...SUMMARY }).map((row) => row.month)).toEqual(['2026-11', '2026-10', '2026-09']);
  });

  it('finds the oldest month, where a stepper stops going back', () => {
    expect(firstMonth(SUMMARY)).toBe('2026-09');
    expect(firstMonth({})).toBeNull();
    expect(firstMonth(undefined)).toBeNull();
  });

  it('write the litres, the guests and the staff as one small line, leaving out what is zero', () => {
    expect(factsText({ fuel_used: 58, cost: 87, guests: 14, staff: 3 })).toBe('58 L · $87.00 · 14 guests · 3 staff');
    expect(factsText({ fuel_used: 80, cost: 120, guests: 0, staff: 5 })).toBe('80 L · $120.00 · 5 staff');
    // A month has no people on it.
    expect(factsText({ fuel_used: 388, cost: 582 })).toBe('388 L · $582.00');
    expect(factsText({ fuel_used: 0, cost: 0, guests: 0, staff: 0 })).toBe('No fuel used');
  });
});

describe('the fuel cost history', () => {
  it('is drawn from the oldest change to the newest, each with the day it took effect', () => {
    expect(pricePoints(HISTORY)).toEqual([
      { label: '1 Jun 2026', value: 1.2 },
      { label: '1 Oct 2026', value: 1.5 },
      { label: 'Unknown date', value: 1.75 },
    ]);
  });

  it('is listed newest first, so the price now is the first row', () => {
    expect(priceRows(HISTORY).map((price) => price.cost)).toEqual([1.75, 1.5, 1.2]);
  });
});

describe('the table of a measure', () => {
  it('is in the order of its chart, and ends with the totals of every figure', () => {
    const rows = departmentTable(STATS, 'cost');
    expect(rows.map((row) => row.department)).toEqual(['ENG', 'Dive & Water sports', 'Front Office', 'Unassigned']);
    expect(totalsOf(rows)).toEqual({ trips: 10, fuel_used: 388, cost: 582, guests: 20, staff: 10 });
    expect(totalsOf([])).toEqual({ trips: 0, fuel_used: 0, cost: 0, guests: 0, staff: 0 });
  });

  it('puts the other figures of a department on its small line, leaving out the one the value shows', () => {
    const frontOffice = STATS['Front Office'];
    expect(departmentFacts({ department: 'Front Office', ...frontOffice }, 'trips')).toBe('58 L · $87.00 · 14 guests · 3 staff');
    expect(departmentFacts({ department: 'Front Office', ...frontOffice }, 'cost')).toBe('2 trips · 58 L · 14 guests · 3 staff');
    const eng = STATS.ENG;
    expect(departmentFacts({ department: 'ENG', ...eng }, 'cost')).toBe('3 trips · 240 L · 5 staff');
    const none = STATS.Unassigned;
    expect(departmentFacts({ department: 'Unassigned', ...none }, 'trips')).toBe('No fuel used');
    expect(departmentFacts({ department: 'Unassigned', ...none }, 'cost')).toBe('1 trip');
  });

  it('does the same for a month, which has no people on it', () => {
    const november = { month: '2026-11', ...SUMMARY['2026-11'] };
    expect(monthFacts(november, 'trips')).toBe('388 L · $582.00');
    expect(monthFacts(november, 'cost')).toBe('6 trips · 388 L');
    expect(monthFacts({ month: '2026-12', trips: 0, fuel_used: 0, cost: 0 }, 'cost')).toBe('No cost');
    expect(monthFacts({ month: '2026-12', trips: 1, fuel_used: 0, cost: 0 }, 'cost')).toBe('1 trip');
  });
});

describe('a report with nothing in it', () => {
  it('is empty when the month has no department and no month has a trip, a litre or a cost', () => {
    expect(isReportEmpty({ department_stats: {}, monthly_summary: {} })).toBe(true);
    expect(isReportEmpty({ department_stats: {}, monthly_summary: { '2026-11': { trips: 0, fuel_used: 0, cost: 0 } } })).toBe(true);
    expect(isReportEmpty({ department_stats: STATS, monthly_summary: {} })).toBe(false);
    expect(isReportEmpty({ department_stats: {}, monthly_summary: SUMMARY })).toBe(false);
  });
});
