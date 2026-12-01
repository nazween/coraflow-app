import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { SCHEMES, flat, renderThemed, setSystemReduceMotion, themed } from '@/ui/primitives/testing';
import { ThemeProvider, contrastRatio, duration } from '@/ui/theme';

import { GAUGE_TICK_HEIGHT, GAUGE_TRACK_HEIGHT, GAUGE_WARN_AT, Gauge, gaugeRatio, gaugeTone } from '../Gauge';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });
const fill = () => screen.getByTestId('gauge-fill');
const width = () => parseFloat(getAnimatedStyle(fill()).width as string);

describe('gaugeTone and gaugeRatio', () => {
  it.each([
    [0, 'ok'],
    [0.5, 'ok'],
    [0.7999, 'ok'],
    [0.8, 'warn'],
    [0.99, 'warn'],
    [1, 'over'],
    [1.7, 'over'],
  ] as const)('a ratio of %s is %s', (ratio, tone) => {
    expect(gaugeTone(ratio)).toBe(tone);
  });

  it('measures a value against its limit and reads anything unusable as nothing', () => {
    expect(gaugeRatio(30, 60)).toBe(0.5);
    expect(gaugeRatio(0.4)).toBe(0.4);
    expect(gaugeRatio(90, 60)).toBe(1.5);
    expect(gaugeRatio(10, 0)).toBe(0);
    expect(gaugeRatio(10, -5)).toBe(0);
    expect(gaugeRatio(-3, 60)).toBe(0);
    expect(gaugeRatio(Number.NaN, 60)).toBe(0);
    expect(gaugeRatio(10, Number.NaN)).toBe(0);
  });
});

describe.each(SCHEMES)('Gauge in %s', (scheme, colors) => {
  it('is a 12 pt track on the grey fill with fully rounded ends', async () => {
    await renderThemed(<Gauge value={30} max={100} arrive={false} />, { scheme });
    expect(GAUGE_TRACK_HEIGHT).toBe(12);
    expect(flat(screen.getByTestId('gauge').props.style).height).toBe(12);
    expect(flat(screen.getByTestId('gauge-track').props.style)).toMatchObject({ borderRadius: 6, backgroundColor: colors.fill2, overflow: 'hidden' });
    expect(flat(fill().props.style)).toMatchObject({ borderRadius: 6 });
  });

  it.each([
    [30, 'tealInk'],
    [79, 'tealInk'],
    [80, 'coralInk'],
    [99, 'coralInk'],
    [100, 'danger'],
    [150, 'danger'],
  ] as const)('with %s percent used the fill is the %s ink', async (percent, ink) => {
    await renderThemed(<Gauge value={percent} max={100} arrive={false} />, { scheme });
    expect(flat(fill().props.style).backgroundColor).toBe(colors[ink]);
  });

  it('puts a 2 pt tick at 80 percent that sticks out 3 pt above and below the track', async () => {
    await renderThemed(<Gauge value={30} max={100} arrive={false} />, { scheme });
    const tick = flat(screen.getByTestId('gauge-tick').props.style);
    expect(tick).toMatchObject({ left: '80%', width: 2, height: 18, marginLeft: -1, top: -3, backgroundColor: colors.lineStrong });
    expect(GAUGE_TICK_HEIGHT).toBe(18);
    expect(GAUGE_WARN_AT).toBe(0.8);
  });

  it('keeps every ink visible against the track: at least 3:1, as a graphic needs', () => {
    for (const ink of ['tealInk', 'coralInk', 'danger'] as const) {
      expect(contrastRatio(colors[ink], colors.fill2)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('Gauge fill', () => {
  it('is as wide as the share used', async () => {
    await renderThemed(<Gauge value={51.2} max={60} arrive={false} />);
    expect(width()).toBeCloseTo((51.2 / 60) * 100, 5);
  });

  it('stops at the end of the track however far over the limit it is', async () => {
    await renderThemed(<Gauge value={150} max={100} arrive={false} />);
    expect(width()).toBe(100);
  });

  it('is empty for a value that is not usable', async () => {
    await renderThemed(<Gauge value={Number.NaN} arrive={false} />);
    expect(width()).toBe(0);
  });

  it('grows from empty in 500 ms the first time, to go with the amount counting up', async () => {
    await renderThemed(<Gauge value={0.6} />);
    expect(width()).toBe(0);
    await advance(duration.countUp / 2);
    const midway = width();
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(60);
    await advance(duration.countUp / 2 + 50);
    expect(width()).toBeCloseTo(60, 3);
  });

  it('is already full-sized with arrive off', async () => {
    await renderThemed(<Gauge value={0.6} arrive={false} />);
    expect(width()).toBeCloseTo(60, 5);
  });

  it('moves to a new value in 340 ms', async () => {
    const view = await render(themed(<Gauge value={0.2} arrive={false} />));
    await advance(100);
    await view.rerender(themed(<Gauge value={0.9} arrive={false} />));
    await advance(duration.standard / 2);
    const midway = width();
    expect(midway).toBeGreaterThan(20);
    expect(midway).toBeLessThan(90);
    await advance(duration.standard);
    expect(width()).toBeCloseTo(90, 3);
  });

  it('jumps under Reduce Motion', async () => {
    const tree = (value: number) => (
      <ThemeProvider scheme="light" reduceMotion reduceTransparency={false}>
        <Gauge value={value} />
      </ThemeProvider>
    );
    const view = await render(tree(0.3));
    await advance(1);
    expect(width()).toBeCloseTo(30, 5);
    await view.rerender(tree(0.8));
    await advance(1);
    expect(width()).toBeCloseTo(80, 5);
  });
});

describe('Gauge for screen readers', () => {
  it('is one image whose label carries the value', async () => {
    await renderThemed(<Gauge value={51.2} max={60} arrive={false} />);
    const gauge = screen.getByTestId('gauge');
    expect(gauge.props).toMatchObject({ accessible: true, accessibilityRole: 'image' });
    expect(gauge.props.accessibilityLabel).toBe('85 percent used, near the limit');
    expect(screen.getByLabelText('85 percent used, near the limit')).toBeTruthy();
  });

  it.each([
    [30, '30 percent used'],
    // The words follow the colour, which follows the exact share, so 79.6 reads as 80 and is still teal.
    [79.6, '80 percent used'],
    [80.4, '80 percent used, near the limit'],
    [100, '100 percent used, over the limit'],
    [150, '150 percent used, over the limit'],
    [0, '0 percent used'],
  ] as const)('says "%s": "%s"', async (percent, words) => {
    await renderThemed(<Gauge value={percent} max={100} arrive={false} />);
    expect(screen.getByTestId('gauge').props.accessibilityLabel).toBe(words);
  });

  it('uses the label it is given, which should carry the value', async () => {
    await renderThemed(<Gauge value={51.2} max={60} arrive={false} accessibilityLabel="85 percent of your 60 dollar limit used" />);
    expect(screen.getByLabelText('85 percent of your 60 dollar limit used')).toBeTruthy();
  });

  it('does not say anything extra for a limit that has no value', async () => {
    await renderThemed(<Gauge value={5} max={0} arrive={false} />);
    expect(screen.getByTestId('gauge').props.accessibilityLabel).toBe('0 percent used');
  });
});

describe('Gauge defaults', () => {
  it('measures against 1 when there is no limit, so the value is a fraction', async () => {
    await renderThemed(<Gauge value={0.85} arrive={false} />);
    expect(screen.getByTestId('gauge').props.accessibilityLabel).toBe('85 percent used, near the limit');
  });
});
