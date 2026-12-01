import React from 'react';
import { Dimensions } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';

import { BarChart, valueLineHeight } from '../BarChart';
import { LineChart } from '../LineChart';
import { fillOf, strokeOf, svgShapes } from '../testing/svg';

const DEPARTMENTS = [
  { label: 'Front Office', value: 12 },
  { label: 'Housekeeping', value: 8 },
  { label: 'Spa', value: 5 },
];
const WEEK = [
  { label: 'Mon', value: 4 },
  { label: 'Tue', value: 7 },
  { label: 'Wed', value: 10 },
  { label: 'Thu', value: 2 },
  { label: 'Fri', value: 0 },
];
const DAYS = Array.from({ length: 31 }, (_, i) => ({ label: `${i + 1}`, value: (i % 7) + 1 }));

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const bars = () => screen.getAllByTestId('bar-chart-bar');
const heightOf = (node: { props: { style?: unknown } }) => flat(node.props.style as never).height as number;
const widthOf = (node: { props: { style?: unknown } }) => flat(node.props.style as never).width as number;

describe.each(SCHEMES)('BarChart in %s', (scheme, colors) => {
  it('draws one bar per point in the sky ink, with the values above them and the labels under', async () => {
    await renderThemed(<BarChart data={WEEK} title="Trips this week" />, { scheme });

    expect(bars()).toHaveLength(4); // Friday is 0: no bar
    for (const rect of svgShapes('RNSVGRect')) expect(fillOf(rect)).toBe(colors.skyInk.toUpperCase());
    for (const point of WEEK) {
      expect(screen.getByText(point.label)).toBeTruthy();
      expect(screen.getByText(String(point.value))).toBeTruthy();
    }
  });

  it('scales the bars to a round number at or above the highest value', async () => {
    await renderThemed(<BarChart data={WEEK} height={160} />, { scheme });
    const [mon, tue, wed, thu] = bars().map(heightOf);
    // The highest value, 10, is a round number already: its bar fills the area.
    expect(wed).toBeCloseTo(160, 5);
    expect(mon).toBeCloseTo(64, 5);
    expect(tue).toBeCloseTo(112, 5);
    expect(thu).toBeCloseTo(32, 5);
  });

  it('stops the tallest bar short of the top when the highest value is not round', async () => {
    await renderThemed(
      <BarChart
        data={[
          { label: 'a', value: 12 },
          { label: 'b', value: 6 },
        ]}
        height={160}
      />,
      { scheme },
    );
    // 12 is not round: the scale goes to 20, so the tallest bar is 60 % of the area.
    expect(heightOf(bars()[0])).toBeCloseTo(96, 5);
    expect(heightOf(bars()[1])).toBeCloseTo(48, 5);
  });

  it('is one element for a screen reader that reads the title and every point', async () => {
    await renderThemed(<BarChart data={DEPARTMENTS} title="Trips by department" />, { scheme });
    const chart = screen.getByLabelText('Trips by department. Bar chart, 3 values. Front Office 12, Housekeeping 8, Spa 5.');
    expect(chart.props.accessible).toBe(true);
    expect(chart.props.accessibilityRole).toBe('image');
  });

  it('writes values with the formatter it is given, in the label too', async () => {
    await renderThemed(<BarChart data={[{ label: 'Nov', value: 1200 }]} formatValue={(v) => `$${v}`} />, { scheme });
    expect(screen.getByText('$1200')).toBeTruthy();
    expect(screen.getByLabelText('Bar chart, 1 value. Nov $1200.')).toBeTruthy();
  });

  it('takes the other colour families', async () => {
    await renderThemed(<BarChart data={WEEK} tone="teal" />, { scheme });
    expect(fillOf(svgShapes('RNSVGRect')[0])).toBe(colors.tealInk.toUpperCase());
  });
});

describe('BarChart values and labels', () => {
  it('shows the value of every bar for 12 points', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ({ label: `M${i + 1}`, value: i + 1 }));
    await renderThemed(<BarChart data={twelve} />);
    for (const point of twelve) expect(screen.getByText(String(point.value))).toBeTruthy();
    expect(screen.getAllByTestId('bar-chart-column')).toHaveLength(12);
  });

  it('leaves the values out for 13 points, thins the labels, and still reads them all to a screen reader', async () => {
    await renderThemed(<BarChart data={DAYS} title="Trips per day" />);
    expect(screen.queryByText('1', { exact: true })).not.toBeNull(); // the first label
    // No value text: only axis labels (1, 7, 13, 19, 25, 31) are written.
    const written = ['1', '7', '13', '19', '25', '31'];
    for (const label of written) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText('2')).toBeNull();
    expect(screen.queryByText('8')).toBeNull();
    expect(screen.getByLabelText(/^Trips per day\. Bar chart, 31 values\. 1 1, 2 2, 3 3,/)).toBeTruthy();
  });

  it('keeps the area of the bars at its height when the highest value is not round, so stepping months does not move the screen', async () => {
    await renderThemed(
      <BarChart
        data={[
          { label: 'a', value: 12 },
          { label: 'b', value: 6 },
        ]}
        height={160}
      />,
    );
    // 160 for the bars, and the value line above the tallest one (17 pt caption + 2 pt gap at the default text size).
    expect(valueLineHeight(1)).toBe(19);
    const line = valueLineHeight(Dimensions.get('window').fontScale);
    expect(flat(screen.getByTestId('bar-chart-bars').props.style)).toMatchObject({ minHeight: 160 + line, alignItems: 'flex-end' });
  });

  it('keeps the area of the bars at its height when every value is 0', async () => {
    await renderThemed(
      <BarChart
        data={[
          { label: 'a', value: 0 },
          { label: 'b', value: 0 },
        ]}
        height={120}
      />,
    );
    expect(screen.queryAllByTestId('bar-chart-bar')).toHaveLength(0);
    expect(flat(screen.getByTestId('bar-chart-bars').props.style).minHeight).toBe(120 + valueLineHeight(Dimensions.get('window').fontScale));
  });

  it('leaves no room for values it does not show, and grows the value line with large text up to 1.2', async () => {
    await renderThemed(<BarChart data={DAYS} height={100} />);
    expect(flat(screen.getByTestId('bar-chart-bars').props.style).minHeight).toBe(100);
    expect(valueLineHeight(1.6)).toBe(Math.ceil(17 * 1.2) + 2);
    expect(valueLineHeight(0.8)).toBe(19);
  });

  it('keeps a small value visible', async () => {
    await renderThemed(<BarChart data={[{ label: 'a', value: 1000 }, { label: 'b', value: 1 }]} height={160} />);
    expect(heightOf(bars()[1])).toBeGreaterThanOrEqual(3);
  });

  it('draws no bar for a value of 0, a negative one or one that is not a number', async () => {
    await renderThemed(
      <BarChart
        data={[
          { label: 'a', value: 0 },
          { label: 'b', value: -4 },
          { label: 'c', value: Number.NaN },
          { label: 'd', value: 3 },
        ]}
      />,
    );
    expect(bars()).toHaveLength(1);
  });

  it('says there is no data', async () => {
    await renderThemed(<BarChart data={[]} title="Fuel" emptyText="No trips this month" />);
    expect(screen.getByText('No trips this month')).toBeTruthy();
    expect(screen.getByLabelText('Fuel. Bar chart. No data.')).toBeTruthy();
    expect(screen.queryAllByTestId('bar-chart-bar')).toHaveLength(0);
  });

  it('lays the bars out in the width it measures', async () => {
    await renderThemed(<BarChart data={WEEK} />);
    await fireEvent(screen.getByTestId('bar-chart'), 'layout', { nativeEvent: { layout: { width: 500, height: 200, x: 0, y: 0 } } });
    const columns = screen.getAllByTestId('bar-chart-column');
    expect(flat(columns[0].props.style).width).toBe(100);
    // Few bars are not allowed to be fat: 36 points at most.
    expect(widthOf(bars()[0])).toBe(36);
  });

  it('can be a ranked list of horizontal bars, with the label first, for long names', async () => {
    await renderThemed(<BarChart data={DEPARTMENTS} horizontal title="Trips by department" />);
    expect(screen.getAllByTestId('bar-chart-row')).toHaveLength(3);
    expect(screen.getByText('Housekeeping')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    const [front, house, spa] = bars().map(widthOf);
    expect(front).toBeGreaterThan(house);
    expect(house).toBeGreaterThan(spa);
    // Same sentence for a screen reader.
    expect(screen.getByLabelText(/^Trips by department\. Bar chart, 3 values\./)).toBeTruthy();
  });
});

describe('BarChart motion and text size', () => {
  it('grows the bars from their foot when it first appears', async () => {
    await renderThemed(<BarChart data={WEEK} />);
    const style = () => getAnimatedStyle(bars()[0]);
    expect(style().transform).toEqual([{ scaleY: 0 }]);
    await settle(400);
    expect(style().transform).toEqual([{ scaleY: 1 }]);
    expect(flat(bars()[0].props.style).transformOrigin).toBe('bottom');
  });

  it('does not animate under Reduce Motion: the bars are there at once', async () => {
    await renderThemed(<BarChart data={WEEK} />, { reduceMotion: true });
    expect(getAnimatedStyle(bars()[0]).transform).toEqual([{ scaleY: 1 }]);
  });

  it('lets the text scale with the system size, up to 1.2 for the chart text', async () => {
    await renderThemed(<BarChart data={WEEK} />);
    const value = screen.getByText('10');
    expect(value.props.allowFontScaling).toBe(true);
    expect(value.props.maxFontSizeMultiplier).toBe(1.2);
    const label = screen.getByText('Mon');
    expect(label.props.maxFontSizeMultiplier).toBe(1.2);
  });
});

describe.each(SCHEMES)('LineChart in %s', (scheme, colors) => {
  it('draws a line in the sky ink with a dot on each point, and the values above the dots', async () => {
    await renderThemed(<LineChart data={WEEK} title="Score" />, { scheme });

    const [line] = svgShapes('RNSVGPath');
    expect(strokeOf(line)).toBe(colors.skyInk.toUpperCase());
    const dots = svgShapes('RNSVGCircle');
    expect(dots).toHaveLength(5);
    for (const dot of dots) {
      expect(strokeOf(dot)).toBe(colors.skyInk.toUpperCase());
      expect(fillOf(dot)).toBe(colors.card.toUpperCase());
    }
    for (const point of WEEK) {
      expect(screen.getByText(point.label)).toBeTruthy();
      expect(screen.getByText(String(point.value))).toBeTruthy();
    }
  });

  it('is one element for a screen reader that reads the title and every point', async () => {
    await renderThemed(<LineChart data={WEEK} title="Average score" formatValue={(v) => `${v}%`} />, { scheme });
    const chart = screen.getByLabelText('Average score. Line chart, 5 values. Mon 4%, Tue 7%, Wed 10%, Thu 2%, Fri 0%.');
    expect(chart.props.accessible).toBe(true);
    expect(chart.props.accessibilityRole).toBe('image');
  });
});

describe('LineChart scale and text', () => {
  const pathY = (index: number) => {
    const d = String(svgShapes('RNSVGPath')[0].props.d);
    const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    return numbers[index * 2 + 1];
  };

  it('puts a higher value higher on the picture, on a scale from zero', async () => {
    await renderThemed(<LineChart data={WEEK} height={160} />);
    // Wed (10) is the highest, Fri (0) the lowest: the smaller the y, the higher on the screen.
    expect(pathY(2)).toBeLessThan(pathY(1));
    expect(pathY(1)).toBeLessThan(pathY(0));
    expect(pathY(4)).toBeGreaterThan(pathY(3));
  });

  it('takes a fixed scale for a score from 0 to 100', async () => {
    await renderThemed(
      <LineChart
        data={[
          { label: 'a', value: 50 },
          { label: 'b', value: 100 },
        ]}
        min={0}
        max={100}
        height={160}
      />,
    );
    // 100 is the top of the plot (24 below the top edge); 50 is halfway down the plot of 128.
    expect(pathY(1)).toBeCloseTo(24, 0);
    expect(pathY(0)).toBeCloseTo(24 + 64, 0);
  });

  it('draws no line for one point, only its dot', async () => {
    await renderThemed(<LineChart data={[{ label: 'Nov', value: 9 }]} />);
    expect(svgShapes('RNSVGPath')).toHaveLength(0);
    expect(svgShapes('RNSVGCircle')).toHaveLength(1);
  });

  it('leaves the values out for more than 12 points and thins the labels', async () => {
    await renderThemed(<LineChart data={DAYS} />);
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.queryByText('8')).toBeNull();
    // 31 labels would be seen as 6, and no value text (1 to 7 repeat as values, so none of them is found twice).
    expect(screen.getAllByText('1')).toHaveLength(1);
  });

  it('says there is no data', async () => {
    await renderThemed(<LineChart data={[]} emptyText="No scores yet" />);
    expect(screen.getByText('No scores yet')).toBeTruthy();
    expect(screen.getByLabelText('Line chart. No data.')).toBeTruthy();
  });

  it('fades in, or is simply there under Reduce Motion', async () => {
    await renderThemed(<LineChart data={WEEK} />);
    expect(getAnimatedStyle(screen.getByTestId('line-chart-line')).opacity).toBe(0);
    await settle(400);
    expect(getAnimatedStyle(screen.getByTestId('line-chart-line')).opacity).toBe(1);
    await screen.unmount();

    await renderThemed(<LineChart data={WEEK} />, { reduceMotion: true });
    expect(getAnimatedStyle(screen.getByTestId('line-chart-line')).opacity).toBe(1);
  });

  it('scales its text with the system size, up to 1.2', async () => {
    await renderThemed(<LineChart data={WEEK} />);
    expect(screen.getByText('10').props.maxFontSizeMultiplier).toBe(1.2);
    expect(screen.getByText('Tue').props.allowFontScaling).toBe(true);
  });
});
