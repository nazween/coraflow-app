import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';

import { Skeleton } from '../Skeleton';
import { SkeletonRow } from '../SkeletonRow';

const HIDDEN = { includeHiddenElements: true } as const;

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

async function layout(node: ReturnType<typeof screen.getByTestId>, width: number, height: number) {
  await fireEvent(node, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height } } });
}

const shimmerX = (testID = 'skeleton-shimmer') =>
  (getAnimatedStyle(screen.getByTestId(testID, HIDDEN)).transform as { translateX: number }[])[0].translateX;

describe.each(SCHEMES)('Skeleton in %s', (scheme, colors) => {
  it('is a grey block with the mockup radius, hidden from screen readers', async () => {
    await renderThemed(<Skeleton width={160} height={14} />, { scheme });
    const node = screen.getByTestId('skeleton', HIDDEN);
    expect(flat(node.props.style)).toMatchObject({ width: 160, height: 14, borderRadius: 8, backgroundColor: colors.fill });
    expect(node.props.accessible).toBe(false);
    expect(node.props.accessibilityElementsHidden).toBe(true);
    expect(node.props.importantForAccessibility).toBe('no-hide-descendants');
    // Hidden elements are left out of queries unless asked for.
    expect(screen.queryByTestId('skeleton')).toBeNull();
  });

  it('makes a circle with half its height as the radius and the same width', async () => {
    await renderThemed(<Skeleton circle height={44} />, { scheme });
    expect(flat(screen.getByTestId('skeleton', HIDDEN).props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
  });

  it('sweeps a light band across itself in 1.2 s, then starts again', async () => {
    await renderThemed(<Skeleton width={200} />, { scheme });
    await layout(screen.getByTestId('skeleton', HIDDEN), 200, 14);
    const at = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
      return shimmerX();
    };
    const start = await at(16);
    expect(start).toBeLessThan(-190);
    const middle = await at(600);
    expect(middle).toBeGreaterThan(start);
    expect(middle).toBeLessThan(200);
    const late = await at(500);
    expect(late).toBeGreaterThan(middle);
    // After a full cycle it is back at the left edge.
    await at(150);
    expect(shimmerX()).toBeLessThan(late);
  });

  it('stays still, with no band at all, under Reduce Motion', async () => {
    await renderThemed(<Skeleton width={200} />, { scheme, reduceMotion: true });
    expect(screen.queryByTestId('skeleton-shimmer', HIDDEN)).toBeNull();
  });

  it('draws the band as a gradient from clear to a highlight to clear', async () => {
    await renderThemed(<Skeleton width={200} />, { scheme });
    const gradient = screen.getByTestId('mock-gradient', HIDDEN);
    const [from, mid, to] = gradient.props.colors as string[];
    expect(from).toMatch(/,0\)$/);
    expect(to).toMatch(/,0\)$/);
    expect(mid).not.toMatch(/,0\)$/);
  });
});

describe.each(SCHEMES)('SkeletonRow in %s', (scheme, colors) => {
  it('is one "Loading" element that is marked busy', async () => {
    await renderThemed(<SkeletonRow count={3} />, { scheme });
    const group = screen.getByRole('progressbar', { name: 'Loading' });
    expect(group.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getAllByTestId('skeleton-row-item')).toHaveLength(3);
  });

  it('has the footprint of a list row: 58 pt at least, with a hairline between rows', async () => {
    await renderThemed(<SkeletonRow count={2} />, { scheme });
    const [first, second] = screen.getAllByTestId('skeleton-row-item');
    expect(flat(first.props.style)).toMatchObject({ minHeight: 58, paddingLeft: 16, paddingRight: 14, paddingTop: 10, paddingBottom: 10 });
    expect(flat(first.props.style).borderTopWidth).toBe(0);
    expect(flat(second.props.style)).toMatchObject({ borderTopColor: colors.sep });
    expect(flat(second.props.style).borderTopWidth).toBeGreaterThan(0);
  });

  it('shows a rounded square, a circle or nothing at the left', async () => {
    await renderThemed(<SkeletonRow leading="square" />, { scheme });
    expect(flat(screen.getAllByTestId('skeleton', HIDDEN)[0].props.style)).toMatchObject({ width: 36, height: 36, borderRadius: 11 });
    await screen.unmount();
    await renderThemed(<SkeletonRow leading="circle" />, { scheme });
    expect(flat(screen.getAllByTestId('skeleton', HIDDEN)[0].props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
    await screen.unmount();
    await renderThemed(<SkeletonRow leading="none" lines={1} />, { scheme });
    expect(screen.getAllByTestId('skeleton', HIDDEN)).toHaveLength(1);
  });

  it('draws one or two text bars', async () => {
    await renderThemed(<SkeletonRow leading="none" lines={2} />, { scheme });
    expect(screen.getAllByTestId('skeleton', HIDDEN)).toHaveLength(2);
  });

  it('can sit on a card, and takes a different spoken label', async () => {
    await renderThemed(<SkeletonRow card accessibilityLabel="Loading exit passes" />, { scheme });
    const group = screen.getByRole('progressbar', { name: 'Loading exit passes' });
    expect(flat(group.props.style)).toMatchObject({ backgroundColor: colors.card, borderRadius: 18 });
  });

  it('draws at least one row for a zero or fractional count', async () => {
    await renderThemed(<SkeletonRow count={0} />, { scheme });
    expect(screen.getAllByTestId('skeleton-row-item')).toHaveLength(1);
  });
});
