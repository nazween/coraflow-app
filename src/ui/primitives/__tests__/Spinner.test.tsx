import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import type { ReactTestRendererJSON } from 'react-test-renderer';

import { Spinner } from '../Spinner';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '../testing';

type Json = ReactTestRendererJSON;

function circle(node: Json | Json[] | null): Json | undefined {
  if (!node || Array.isArray(node)) return undefined;
  if (node.type === 'RNSVGCircle') return node;
  for (const child of node.children ?? []) {
    if (typeof child === 'string') continue;
    const found = circle(child);
    if (found) return found;
  }
  return undefined;
}

const argb = (paint: unknown) => `#${((paint as { payload: number }).payload & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`;

afterEach(() => {
  setSystemReduceMotion(false);
});

describe.each(SCHEMES)('Spinner in %s', (scheme, colors) => {
  it('is a 20 pt ring in the text colour, three quarters drawn, hidden from screen readers', async () => {
    await renderThemed(<Spinner />, { scheme });
    const node = screen.getByTestId('spinner', { includeHiddenElements: true });
    expect(flat(node.props.style)).toMatchObject({ width: 20, height: 20 });
    expect(node.props).toMatchObject({ accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
    const ring = circle(screen.toJSON())!;
    expect(argb(ring.props.stroke)).toBe(colors.text.toUpperCase());
    expect(ring.props.strokeWidth).toBe(2.5);
    const radius = (20 - 2.5) / 2;
    const circumference = 2 * Math.PI * radius;
    const dash = ring.props.strokeDasharray as number[];
    expect(dash[0] / (dash[0] + dash[1])).toBeCloseTo(0.75, 5);
    expect(dash[0] + dash[1]).toBeCloseTo(circumference, 5);
  });

  it('takes a size, a thickness and a colour', async () => {
    await renderThemed(<Spinner size={16} thickness={2} color="#336699" testID="small" />, { scheme });
    const node = screen.getByTestId('small', { includeHiddenElements: true });
    expect(flat(node.props.style)).toMatchObject({ width: 16, height: 16 });
    const ring = circle(screen.toJSON())!;
    expect(argb(ring.props.stroke)).toBe('#336699');
    expect(ring.props.strokeWidth).toBe(2);
  });

  it('turns once every 700 ms, and keeps turning (also under Reduce Motion)', async () => {
    jest.useFakeTimers();
    // The phone's Reduce Motion: the theme flag and Reanimated's own system flag.
    setSystemReduceMotion(true);
    try {
      await renderThemed(<Spinner />, { scheme, reduceMotion: true });
      const angle = () => {
        const node = screen.getByTestId('spinner', { includeHiddenElements: true });
        return parseFloat((getAnimatedStyle(node).transform as { rotate: string }[])[0].rotate);
      };
      await act(async () => {
        jest.advanceTimersByTime(350);
      });
      expect(angle()).toBeCloseTo(180, -1);
      await act(async () => {
        jest.advanceTimersByTime(700);
      });
      // 1050 ms in: a turn and a half, so it has wrapped round and is still moving.
      expect(angle()).toBeCloseTo(180, -1);
      await act(async () => {
        jest.advanceTimersByTime(175);
      });
      expect(angle()).toBeCloseTo(270, -1);
    } finally {
      jest.useRealTimers();
    }
  });
});
