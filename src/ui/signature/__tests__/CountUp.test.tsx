import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { SCHEMES, flat, renderThemed, themed } from '@/ui/primitives/testing';
import { ThemeProvider, duration, easing, resolveEasing } from '@/ui/theme';

import { CountUp, formatCount } from '../CountUp';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

/** What the numeral shows right now. */
const shown = () => screen.getByTestId('count').props.children as string;

describe('formatCount', () => {
  it.each([
    [0, 0, '0'],
    [7, 0, '7'],
    [999, 0, '999'],
    [1000, 0, '1,000'],
    [1234567, 0, '1,234,567'],
    [1234.5, 1, '1,234.5'],
    [51.2, 2, '51.20'],
    [0.5, 0, '1'],
    [-1234, 0, '-1,234'],
    [-0.2, 0, '0'],
    [-0.2, 1, '-0.2'],
    [Number.NaN, 0, ''],
    [Infinity, 0, ''],
  ])('formats %s with %s decimals as "%s"', (value, decimals, expected) => {
    expect(formatCount(value, decimals)).toBe(expected);
  });
});

describe.each(SCHEMES)('CountUp in %s', (scheme, colors) => {
  it('is a 40 pt lagoon numeral with equal-width digits, scaling to 1.3 at most', async () => {
    await renderThemed(<CountUp value={42} testID="count" animate={false} />, { scheme });
    const node = screen.getByTestId('count');
    const style = flat(node.props.style);
    expect(style).toMatchObject({ fontSize: 40, color: colors.lagoon, fontVariant: ['tabular-nums'] });
    expect(node.props.allowFontScaling).toBe(true);
    expect(node.props.maxFontSizeMultiplier).toBe(1.3);
  });

  it('takes another role and ink', async () => {
    await renderThemed(<CountUp value={42} role="numeralXL" tone="tealInk" testID="count" animate={false} />, { scheme });
    expect(flat(screen.getByTestId('count').props.style)).toMatchObject({ fontSize: 52, color: colors.tealInk });
  });
});

describe('CountUp counting', () => {
  it('counts from 0 to the value in 500 ms, quickly at first and slowly at the end', async () => {
    await renderThemed(<CountUp value={1000} testID="count" />);
    expect(shown()).toBe('0');
    const ease = resolveEasing(easing.ease);
    expect(duration.countUp).toBe(500);

    await advance(100);
    const early = Number(shown().replace(/,/g, ''));
    // Fast at the start: well over the 20 % a linear count would be at, and not yet there.
    expect(early).toBeGreaterThan(300);
    expect(early).toBeLessThan(1000);
    expect(early).toBeCloseTo(1000 * ease(0.2), -2);

    await advance(150);
    const later = Number(shown().replace(/,/g, ''));
    expect(later).toBeGreaterThan(early);
    expect(later).toBeLessThan(1000);

    await advance(300);
    expect(shown()).toBe('1,000');
    // Done: no timer left running for it.
    const settled = jest.getTimerCount();
    await advance(1000);
    expect(jest.getTimerCount()).toBeLessThanOrEqual(settled);
    expect(shown()).toBe('1,000');
  });

  it('never shows a number past the value or before the start', async () => {
    await renderThemed(<CountUp value={80} from={20} testID="count" />);
    for (let i = 0; i < 12; i++) {
      const value = Number(shown().replace(/,/g, ''));
      expect(value).toBeGreaterThanOrEqual(20);
      expect(value).toBeLessThanOrEqual(80);
      await advance(50);
    }
    expect(shown()).toBe('80');
  });

  it('counts on from what is showing when the value changes', async () => {
    const view = await renderThemed(<CountUp value={100} testID="count" />);
    await advance(600);
    expect(shown()).toBe('100');
    await view.rerender(themed(<CountUp value={150} testID="count" />));
    await advance(60);
    const value = Number(shown());
    expect(value).toBeGreaterThanOrEqual(100);
    expect(value).toBeLessThan(150);
    await advance(600);
    expect(shown()).toBe('150');
  });

  it('counts down too, and picks up from the middle of an unfinished count', async () => {
    const view = await renderThemed(<CountUp value={100} testID="count" />);
    await advance(100);
    const middle = Number(shown());
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(100);
    await view.rerender(themed(<CountUp value={10} testID="count" />));
    await advance(30);
    expect(Number(shown())).toBeLessThanOrEqual(middle);
    await advance(600);
    expect(shown()).toBe('10');
  });

  it('writes the number with a format function, while it counts and at the end', async () => {
    await renderThemed(<CountUp value={5120} testID="count" format={(n) => `$${formatCount(n / 100, 2)}`} />);
    expect(shown()).toBe('$0.00');
    await advance(40);
    expect(shown()).toMatch(/^\$\d+\.\d{2}$/);
    await advance(600);
    expect(shown()).toBe('$51.20');
  });

  it('writes decimals', async () => {
    await renderThemed(<CountUp value={12.5} decimals={1} testID="count" />);
    await advance(600);
    expect(shown()).toBe('12.5');
  });

  it('does not count when it starts on its own value', async () => {
    await renderThemed(<CountUp value={0} testID="count" />);
    expect(shown()).toBe('0');
    await renderThemed(<CountUp value={30} from={30} testID="count2" />);
    expect(screen.getByTestId('count2').props.children).toBe('30');
  });

  it('shows the value at once with animate off', async () => {
    await renderThemed(<CountUp value={1234} testID="count" animate={false} />);
    expect(shown()).toBe('1,234');
  });

  it('shows the value at once under Reduce Motion, and when the setting changes while it counts', async () => {
    await renderThemed(<CountUp value={1234} testID="count" />, { reduceMotion: true });
    expect(shown()).toBe('1,234');
    await screen.unmount();

    const view = await render(
      <ThemeProvider scheme="light" reduceMotion={false} reduceTransparency={false}>
        <CountUp value={1234} testID="count" />
      </ThemeProvider>,
    );
    await advance(50);
    expect(shown()).not.toBe('1,234');
    await view.rerender(
      <ThemeProvider scheme="light" reduceMotion reduceTransparency={false}>
        <CountUp value={1234} testID="count" />
      </ThemeProvider>,
    );
    await advance(0);
    expect(shown()).toBe('1,234');
  });

  it('takes another duration', async () => {
    await renderThemed(<CountUp value={100} testID="count" duration={100} />);
    await advance(120);
    expect(shown()).toBe('100');
  });

  it('shows nothing for a value that is not a number, and does not start a frame loop', async () => {
    const frame = jest.spyOn(globalThis, 'requestAnimationFrame');
    await renderThemed(<CountUp value={Number.NaN} testID="count" />);
    expect(shown()).toBe('');
    expect(frame).not.toHaveBeenCalled();
  });

  it('stops its frame loop when it is unmounted mid-count', async () => {
    const request = jest.spyOn(globalThis, 'requestAnimationFrame');
    const cancel = jest.spyOn(globalThis, 'cancelAnimationFrame');
    const view = await renderThemed(<CountUp value={1000} testID="count" />);
    await advance(50);
    const last = request.mock.results[request.mock.results.length - 1].value;
    await view.unmount();
    expect(cancel).toHaveBeenCalledWith(last);
  });
});

describe('CountUp for screen readers', () => {
  it('is labelled with the final number from the first frame, and the label never changes while it counts', async () => {
    await renderThemed(<CountUp value={1234} testID="count" />);
    const labels = new Set<string>();
    for (let i = 0; i < 14; i++) {
      labels.add(screen.getByTestId('count').props.accessibilityLabel);
      await advance(40);
    }
    expect(shown()).toBe('1,234');
    expect([...labels]).toEqual(['1,234']);
    expect(screen.getByLabelText('1,234')).toBeTruthy();
  });

  it('labels the final text written by the format function', async () => {
    await renderThemed(<CountUp value={61} testID="count" format={(n) => `${Math.round(n)}%`} />);
    expect(screen.getByTestId('count').props.accessibilityLabel).toBe('61%');
  });

  it('takes a label of its own, for a number whose digits read badly', async () => {
    await renderThemed(<CountUp value={61} testID="count" accessibilityLabel="61 percent" />);
    expect(screen.getByTestId('count').props.accessibilityLabel).toBe('61 percent');
  });
});

describe('CountUp announcements', () => {
  const announce = () => jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);

  it('announces the new final number once when the value changes, not on the first render and not per frame', async () => {
    const spy = announce();
    const view = await renderThemed(<CountUp value={10} testID="count" announce />);
    await advance(600);
    expect(spy).not.toHaveBeenCalled();
    await view.rerender(themed(<CountUp value={250} testID="count" announce />));
    await advance(600);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('250');
    // The same value again says nothing.
    await view.rerender(themed(<CountUp value={250} testID="count" announce />));
    await advance(600);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('says what its own label says, and nothing at all unless it was asked to', async () => {
    const spy = announce();
    const view = await renderThemed(<CountUp value={10} testID="count" accessibilityLabel="10 percent" announce />);
    await view.rerender(themed(<CountUp value={20} testID="count" accessibilityLabel="20 percent" announce />));
    expect(spy).toHaveBeenCalledWith('20 percent');
    spy.mockClear();
    await view.rerender(themed(<CountUp value={30} testID="count" accessibilityLabel="30 percent" />));
    await advance(600);
    expect(spy).not.toHaveBeenCalled();
  });
});
