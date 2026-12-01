import { darkColors, lightColors } from '@/ui/theme';

import {
  MAX_VALUE_LABELS,
  axisLabelStep,
  chartDomain,
  chartInk,
  cleanPoints,
  describeChart,
  formatChartValue,
  fraction,
  niceCeil,
  showsAxisLabel,
  showsValues,
} from '../chartMath';

describe('niceCeil', () => {
  it.each([
    [0, 1],
    [-4, 1],
    [Number.NaN, 1],
    [0.3, 0.5],
    [1, 1],
    [1.1, 2],
    [2, 2],
    [2.2, 2.5],
    [4, 5],
    [7, 10],
    [12, 20],
    [48, 50],
    [51, 100],
    [820, 1000],
    [1284.35, 2000],
  ])('rounds %p up to %p', (value, expected) => {
    expect(niceCeil(value)).toBeCloseTo(expected, 9);
  });
});

describe('chartDomain', () => {
  it('starts at zero and ends at a round number above the highest value', () => {
    expect(chartDomain([3, 7, 12])).toEqual([0, 20]);
    expect(chartDomain([0, 0])).toEqual([0, 1]);
    expect(chartDomain([])).toEqual([0, 1]);
  });

  it('starts at the lowest value when that is below zero', () => {
    expect(chartDomain([-5, 3])[0]).toBe(-5);
  });

  it('takes fixed ends, for a score from 0 to 100', () => {
    expect(chartDomain([62, 71], { min: 0, max: 100 })).toEqual([0, 100]);
    expect(chartDomain([62, 71], { min: 50, max: 80 })).toEqual([50, 80]);
  });

  it('never gives an empty range', () => {
    expect(chartDomain([5], { min: 10, max: 10 })).toEqual([10, 11]);
    expect(chartDomain([5], { min: 10, max: 4 })).toEqual([10, 11]);
  });

  it('ignores values that are not numbers', () => {
    expect(chartDomain([Number.NaN, 3, Infinity])).toEqual([0, 5]);
  });
});

describe('fraction', () => {
  it('places a value between the ends and holds it there', () => {
    expect(fraction(5, 0, 10)).toBe(0.5);
    expect(fraction(-3, 0, 10)).toBe(0);
    expect(fraction(30, 0, 10)).toBe(1);
    expect(fraction(Number.NaN, 0, 10)).toBe(0);
    expect(fraction(5, 10, 10)).toBe(0);
  });
});

describe('labels', () => {
  it('writes values for 12 points or fewer, and not for more', () => {
    expect(MAX_VALUE_LABELS).toBe(12);
    expect(showsValues(0)).toBe(false);
    expect(showsValues(1)).toBe(true);
    expect(showsValues(12)).toBe(true);
    expect(showsValues(13)).toBe(false);
  });

  it('keeps every axis label up to 12 points and thins them after that', () => {
    for (const count of [1, 7, 12]) {
      expect(axisLabelStep(count)).toBe(1);
      expect(Array.from({ length: count }, (_, i) => showsAxisLabel(i, count)).every(Boolean)).toBe(true);
    }
    // 31 days: every sixth label, starting with the first.
    expect(axisLabelStep(31)).toBe(6);
    const shown = Array.from({ length: 31 }, (_, i) => i).filter((i) => showsAxisLabel(i, 31));
    expect(shown).toEqual([0, 6, 12, 18, 24, 30]);
  });
});

describe('formatChartValue', () => {
  it.each([
    [0, '0'],
    [7, '7'],
    [1284, '1,284'],
    [1284.35, '1,284.35'],
    [4.5, '4.5'],
    [0.1 + 0.2, '0.3'],
    [-12, '-12'],
    [-0.001, '0'],
    [1000000, '1,000,000'],
    [Number.NaN, ''],
  ])('writes %p as %p', (value, expected) => {
    expect(formatChartValue(value)).toBe(expected);
  });
});

describe('describeChart', () => {
  const points = [
    { label: 'Front Office', value: 12 },
    { label: 'Housekeeping', value: 8 },
  ];

  it('lists the title, the kind, how many values and each point', () => {
    expect(describeChart('Bar chart', points, formatChartValue, 'Trips by department')).toBe(
      'Trips by department. Bar chart, 2 values. Front Office 12, Housekeeping 8.',
    );
  });

  it('uses the chart\'s own formatter', () => {
    expect(describeChart('Line chart', [{ label: 'Nov', value: 1200 }], (v) => `$${v}`)).toBe('Line chart, 1 value. Nov $1200.');
  });

  it('says there is no data', () => {
    expect(describeChart('Bar chart', [], formatChartValue, 'Fuel')).toBe('Fuel. Bar chart. No data.');
  });
});

describe('cleanPoints', () => {
  it('makes every value a number and every label a text', () => {
    expect(
      cleanPoints([
        { label: 'a', value: 3 },
        { label: 'b', value: Number.NaN },
        { label: 'c', value: '7' as unknown as number },
        { label: undefined as unknown as string, value: 1 },
      ]),
    ).toEqual([
      { label: 'a', value: 3 },
      { label: 'b', value: 0 },
      { label: 'c', value: 0 },
      { label: '', value: 1 },
    ]);
    expect(cleanPoints(null)).toEqual([]);
    expect(cleanPoints(undefined)).toEqual([]);
  });
});

describe('chartInk', () => {
  it('maps each family to a theme ink in both schemes', () => {
    expect(chartInk(lightColors, 'sky')).toBe(lightColors.skyInk);
    expect(chartInk(darkColors, 'teal')).toBe(darkColors.tealInk);
    expect(chartInk(lightColors, 'coral')).toBe(lightColors.coralInk);
    expect(chartInk(darkColors, 'lagoon')).toBe(darkColors.lagoon);
  });
});
