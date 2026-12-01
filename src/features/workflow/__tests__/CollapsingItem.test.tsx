import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { flat, renderThemed, setSystemReduceMotion, themed } from '@/ui/primitives/testing';

import { COLLAPSE_FADE_MS, COLLAPSE_HEIGHT_MS, CollapsingItem } from '../CollapsingItem';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const HIDDEN = { includeHiddenElements: true } as const;
const wrapper = () => getAnimatedStyle(screen.getByTestId('collapsing-item', HIDDEN));

async function measure(height = 80) {
  // The row is the inner view: it reports its natural height.
  await fireEvent(screen.getByTestId('collapsing-item-content', HIDDEN), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } });
  await advance(16);
}

function Item({ collapsed, onCollapsed, itemKey }: { collapsed: boolean; onCollapsed?: () => void; itemKey?: string }) {
  return (
    <CollapsingItem collapsed={collapsed} onCollapsed={onCollapsed} itemKey={itemKey}>
      <Text>Row</Text>
    </CollapsingItem>
  );
}

describe('CollapsingItem', () => {
  it('has the numbers of the mockup: height 280 ms, fade 200 ms', () => {
    expect(COLLAPSE_HEIGHT_MS).toBe(280);
    expect(COLLAPSE_FADE_MS).toBe(200);
  });

  it('shows its row at full height and full opacity while open', async () => {
    await renderThemed(<Item collapsed={false} />);
    expect(screen.getByText('Row')).toBeTruthy();
    await measure(80);
    expect(wrapper()).toMatchObject({ height: 80, opacity: 1 });
    expect(screen.getByTestId('collapsing-item', HIDDEN).props.pointerEvents).toBe('auto');
  });

  it('folds the height over 280 ms and fades over 200 ms, then says it is done once', async () => {
    const onCollapsed = jest.fn();
    const view = await renderThemed(<Item collapsed={false} onCollapsed={onCollapsed} />);
    await measure(80);

    await view.rerender(themed(<Item collapsed onCollapsed={onCollapsed} />));
    await advance(100);
    const height = wrapper().height as number;
    expect(height).toBeLessThan(80);
    expect(height).toBeGreaterThan(0);
    expect(wrapper().opacity as number).toBeLessThan(1);
    expect(wrapper().opacity as number).toBeGreaterThan(0);

    // The fade is over at 200 ms, while the height is still folding.
    await advance(COLLAPSE_FADE_MS - 100 + 5);
    expect(wrapper().opacity).toBe(0);
    expect(onCollapsed).not.toHaveBeenCalled();

    await advance(COLLAPSE_HEIGHT_MS - COLLAPSE_FADE_MS + 20);
    expect(wrapper().height).toBe(0);
    expect(onCollapsed).toHaveBeenCalledTimes(1);

    await advance(1000);
    expect(onCollapsed).toHaveBeenCalledTimes(1);
  });

  it('takes no touches and is hidden from screen readers once collapsed', async () => {
    const view = await renderThemed(<Item collapsed={false} />);
    await view.rerender(themed(<Item collapsed />));
    const node = screen.getByTestId('collapsing-item', HIDDEN);
    expect(node.props.pointerEvents).toBe('none');
    expect(node.props.accessibilityElementsHidden).toBe(true);
    expect(node.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(flat(node.props.style).overflow).toBe('hidden');
  });

  it('opens again in place when collapsed turns false (Undo)', async () => {
    const view = await renderThemed(<Item collapsed={false} />);
    await measure(80);
    await view.rerender(themed(<Item collapsed />));
    await advance(COLLAPSE_HEIGHT_MS + 50);
    expect(wrapper().height).toBe(0);

    await view.rerender(themed(<Item collapsed={false} />));
    await advance(100);
    expect(wrapper().height as number).toBeGreaterThan(0);
    expect(wrapper().height as number).toBeLessThan(80);
    await advance(COLLAPSE_HEIGHT_MS);
    expect(wrapper()).toMatchObject({ height: 80, opacity: 1 });
    expect(screen.getByTestId('collapsing-item', HIDDEN).props.pointerEvents).toBe('auto');
  });

  it('starts closed, with no movement, when it is collapsed from the first render', async () => {
    const onCollapsed = jest.fn();
    await renderThemed(<Item collapsed onCollapsed={onCollapsed} />);
    await measure(80);
    expect(wrapper()).toMatchObject({ height: 0, opacity: 0 });
    // It was never open, so nothing "finished folding".
    expect(onCollapsed).not.toHaveBeenCalled();
  });

  it('follows its content when the row changes height while it is open', async () => {
    await renderThemed(<Item collapsed={false} />);
    await measure(80);
    await measure(120);
    expect(wrapper().height).toBe(120);
  });

  it('does not take a half-folded row for the real one', async () => {
    const view = await renderThemed(<Item collapsed={false} />);
    await measure(80);
    await view.rerender(themed(<Item collapsed />));
    await advance(100);
    // A layout report in the middle of the fold (the content is still 80 pt tall) must not change what the row opens back to.
    await measure(30);
    await view.rerender(themed(<Item collapsed={false} />));
    await advance(COLLAPSE_HEIGHT_MS + 50);
    expect(wrapper().height).toBe(80);
  });

  it('only fades under Reduce Motion, then drops the height at once and says it is done', async () => {
    setSystemReduceMotion(true);
    const onCollapsed = jest.fn();
    const view = await renderThemed(<Item collapsed={false} onCollapsed={onCollapsed} />, { reduceMotion: true });
    await measure(80);

    await view.rerender(themed(<Item collapsed onCollapsed={onCollapsed} />, { reduceMotion: true }));
    await advance(100);
    // No sliding: the height has not moved while the row fades.
    expect(wrapper().height).toBe(80);
    expect(wrapper().opacity as number).toBeLessThan(1);
    expect(onCollapsed).not.toHaveBeenCalled();

    await advance(COLLAPSE_FADE_MS);
    expect(wrapper()).toMatchObject({ height: 0, opacity: 0 });
    expect(onCollapsed).toHaveBeenCalledTimes(1);
  });

  it('comes back at full height at once under Reduce Motion, fading in', async () => {
    setSystemReduceMotion(true);
    const view = await renderThemed(<Item collapsed />, { reduceMotion: true });
    await measure(80);
    await view.rerender(themed(<Item collapsed={false} />, { reduceMotion: true }));
    await advance(16);
    expect(wrapper().height).toBe(80);
    await advance(COLLAPSE_FADE_MS);
    expect(wrapper().opacity).toBe(1);
  });

  describe('in a recycling list (FlashList hands the wrapper of a removed row to another item)', () => {
    it('shows the new item open at once, with no animation, and takes its own height', async () => {
      const onX = jest.fn();
      const view = await renderThemed(<Item itemKey="x" collapsed={false} onCollapsed={onX} />);
      await measure(80);
      await view.rerender(themed(<Item itemKey="x" collapsed onCollapsed={onX} />));
      await advance(COLLAPSE_HEIGHT_MS + 50);
      expect(wrapper().height).toBe(0);
      expect(onX).toHaveBeenCalledTimes(1);

      // The same instance now shows item y, which is not collapsed.
      const onY = jest.fn();
      await view.rerender(themed(<Item itemKey="y" collapsed={false} onCollapsed={onY} />));
      await advance(16);
      // No opening animation: at once full opacity and the last measured height (x's), not a 280 ms grow from 0.
      expect(wrapper()).toMatchObject({ height: 80, opacity: 1 });
      expect(screen.getByTestId('collapsing-item', HIDDEN).props.pointerEvents).toBe('auto');

      // Item y is taller than x was: its first layout is taken as its height.
      await measure(120);
      expect(wrapper()).toMatchObject({ height: 120, opacity: 1 });
      await advance(COLLAPSE_HEIGHT_MS);
      expect(wrapper()).toMatchObject({ height: 120, opacity: 1 });
      expect(onY).not.toHaveBeenCalled();
    });

    it('shows a new item that is already collapsed as folded, with no animation and no report', async () => {
      const view = await renderThemed(<Item itemKey="x" collapsed={false} />);
      await measure(80);
      const onY = jest.fn();
      await view.rerender(themed(<Item itemKey="y" collapsed onCollapsed={onY} />));
      await advance(16);
      expect(wrapper().opacity).toBe(0);
      await measure(60);
      expect(wrapper()).toMatchObject({ height: 0, opacity: 0 });
      await advance(COLLAPSE_HEIGHT_MS + 50);
      expect(onY).not.toHaveBeenCalled();
    });

    it('drops the end of a fold that was started for the item before', async () => {
      const onX = jest.fn();
      const onY = jest.fn();
      const view = await renderThemed(<Item itemKey="x" collapsed={false} onCollapsed={onX} />);
      await measure(80);
      await view.rerender(themed(<Item itemKey="x" collapsed onCollapsed={onX} />));
      await advance(100);
      // Recycled in the middle of the fold.
      await view.rerender(themed(<Item itemKey="y" collapsed={false} onCollapsed={onY} />));
      await advance(COLLAPSE_HEIGHT_MS + 50);
      expect(onX).not.toHaveBeenCalled();
      expect(onY).not.toHaveBeenCalled();
      await measure(70);
      expect(wrapper()).toMatchObject({ height: 70, opacity: 1 });
    });
  });
});
