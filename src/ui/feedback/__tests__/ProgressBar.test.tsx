import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { ThemeProvider, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';

import { ProgressBar } from '../ProgressBar';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const fillWidth = () => getAnimatedStyle(screen.getByTestId('progress-bar-fill')).width as string;
const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe.each(SCHEMES)('ProgressBar in %s', (scheme, colors) => {
  it('is an 8 pt grey track with a teal fill', async () => {
    await renderThemed(<ProgressBar value={0.4} />, { scheme });
    expect(flat(screen.getByTestId('progress-bar').props.style)).toMatchObject({ height: 8, borderRadius: 4, backgroundColor: colors.fill2 });
    expect(flat(screen.getByTestId('progress-bar-fill').props.style)).toMatchObject({ backgroundColor: colors.teal });
    expect(fillWidth()).toBe('40%');
  });

  it('reports its value to screen readers as a progress bar', async () => {
    await renderThemed(<ProgressBar value={0.6} accessibilityLabel="Rooms cleaned" valueText="12 of 20 rooms" />, { scheme });
    const bar = screen.getByRole('progressbar', { name: 'Rooms cleaned' });
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 60, text: '12 of 20 rooms' });
  });

  it('holds out-of-range and broken values to the ends', async () => {
    await renderThemed(<ProgressBar value={1.7} />, { scheme });
    expect(screen.getByTestId('progress-bar').props.accessibilityValue.now).toBe(100);
    await screen.unmount();
    await renderThemed(<ProgressBar value={-3} />, { scheme });
    expect(screen.getByTestId('progress-bar').props.accessibilityValue.now).toBe(0);
    await screen.unmount();
    await renderThemed(<ProgressBar value={Number.NaN} />, { scheme });
    expect(screen.getByTestId('progress-bar').props.accessibilityValue.now).toBe(0);
  });

  it('takes a different height, as the widgets do', async () => {
    await renderThemed(<ProgressBar value={0.5} height={6} />, { scheme });
    expect(flat(screen.getByTestId('progress-bar').props.style)).toMatchObject({ height: 6, borderRadius: 3 });
  });
});

describe('ProgressBar motion', () => {
  const tree = (value: number, reduceMotion: boolean) => (
    <ThemeProvider scheme="light" reduceMotion={reduceMotion} reduceTransparency={false}>
      <ProgressBar value={value} />
    </ThemeProvider>
  );

  it('grows to a new value over the standard duration', async () => {
    const view = await render(tree(0.2, false));
    expect(fillWidth()).toBe('20%');
    await view.rerender(tree(0.8, false));
    await settle(duration.standard / 2);
    const midway = parseFloat(fillWidth());
    expect(midway).toBeGreaterThan(20);
    expect(midway).toBeLessThan(80);
    await settle(duration.standard);
    expect(parseFloat(fillWidth())).toBeCloseTo(80, 5);
  });

  it('jumps to the new value under Reduce Motion', async () => {
    const view = await render(tree(0.2, true));
    await view.rerender(tree(0.9, true));
    await settle(1);
    expect(fillWidth()).toBe('90%');
  });
});
