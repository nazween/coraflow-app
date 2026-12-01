import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import * as Haptics from 'expo-haptics';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { getAnimatedStyle } from 'react-native-reanimated';

import { SCHEMES, flat, renderThemed, setSystemReduceMotion, themed } from '@/ui/primitives/testing';
import { ThemeProvider, duration } from '@/ui/theme';
import { accentColorsFor } from '@/ui/theme/color';

import { QUICK_ACTION_LIFT_MS, QUICK_ACTION_LIFT_SCALE, QUICK_ACTION_SETTLE_MS, QuickActionGrid, type QuickActionItem } from '../QuickActionGrid';

const ITEMS: QuickActionItem[] = [
  { id: 'wifi', label: 'WiFi code', icon: 'wifi' },
  { id: 'exit', label: 'Exit pass', icon: 'exit' },
  { id: 'buggy', label: 'Buggy', icon: 'buggy' },
  { id: 'room', label: 'My room', icon: 'bed', badge: 2 },
];
const IDS = ITEMS.map((item) => item.id);

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });
const hidden = { includeHiddenElements: true } as const;

/** Four 80 x 94 tiles with 10 pt gaps fill 350 pt. */
async function layout(width = 350) {
  await act(async () => {
    screen.getByTestId('quick-action-grid').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height: 94 } } });
  });
  await advance(30);
}

/** Where a tile is on screen, from its animated style. */
function place(id: string) {
  const style = getAnimatedStyle(screen.getByTestId(`quick-action-cell-${id}`, hidden)) as {
    transform: ({ translateX?: number } & { translateY?: number } & { scale?: number })[];
    opacity: number;
    zIndex: number;
    shadowOpacity: number;
  };
  const get = (key: 'translateX' | 'translateY' | 'scale') => style.transform.find((entry) => key in entry)?.[key] as number;
  return { x: get('translateX'), y: get('translateY'), scale: get('scale'), opacity: style.opacity, zIndex: style.zIndex, shadow: style.shadowOpacity };
}

const pan = (id: string) => getByGestureTestId(`quick-action-pan-${id}`);

type Handlers = {
  onStart: (event: object) => void;
  onUpdate: (event: object) => void;
  onFinalize: (event: object, success: boolean) => void;
};
/**
 * The pan's own callbacks, to drive a drag one step at a time (fireGestureHandler always plays a whole gesture). Each
 * step then runs the fake clock by 0 ms, which is what delivers what a worklet handed to scheduleOnRN (a microtask,
 * which the fake timers hold back).
 */
const handlers = (id: string) => (pan(id) as unknown as { handlers: Handlers }).handlers;

/** Steps of one drag: the long press has passed, the finger moves, the finger lifts (or the system cancels). */
const lift = (id: string) =>
  act(async () => {
    handlers(id).onStart({});
    jest.advanceTimersByTime(0);
  });
const move = (id: string, translationX: number, translationY = 0) =>
  act(async () => {
    handlers(id).onUpdate({ translationX, translationY });
    jest.advanceTimersByTime(0);
  });
const release = (id: string, success = true) =>
  act(async () => {
    handlers(id).onFinalize({}, success);
    jest.advanceTimersByTime(0);
  });

/** A whole drag in one go: lift, move through these points, let go at the last one. */
const fling = (id: string, ...points: [number, number?][]) =>
  act(async () => {
    fireGestureHandler(pan(id), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 0, translationY: 0 },
      ...points.map(([translationX, translationY = 0]) => ({ translationX, translationY })),
    ]);
    jest.advanceTimersByTime(0);
  });

describe('layout', () => {
  it('puts the tiles in a row of four, 10 pt apart, and is one tile high', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />);
    await layout();
    expect(IDS.map((id) => place(id).x)).toEqual([0, 90, 180, 270]);
    expect(IDS.map((id) => place(id).y)).toEqual([0, 0, 0, 0]);
    expect(flat(screen.getByTestId('quick-action-grid').props.style).height).toBe(94);
    const cell = flat(screen.getByTestId('quick-action-cell-wifi', hidden).props.style);
    expect(cell).toMatchObject({ position: 'absolute', width: 80, minHeight: 94, borderRadius: 18 });
  });

  it('wraps into a second row after four, which makes the grid taller', async () => {
    const eight: QuickActionItem[] = [...ITEMS, ...ITEMS.map((item) => ({ ...item, id: `${item.id}2` }))];
    await renderThemed(<QuickActionGrid items={eight} />);
    await layout();
    expect(place('wifi2').x).toBe(0);
    expect(place('wifi2').y).toBe(104);
    expect(place('room2')).toMatchObject({ x: 270, y: 104 });
    expect(flat(screen.getByTestId('quick-action-grid').props.style).height).toBe(94 * 2 + 10);
  });

  it('takes another number of columns and gap', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} columns={2} gap={20} />);
    await layout(300);
    expect(place('exit').x).toBe(160);
    expect(place('buggy')).toMatchObject({ x: 0, y: 114 });
  });

  it('re-lays itself out when the width changes, without gliding', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />);
    await layout(350);
    await layout(410);
    // 410 = 4 x 95 + 3 x 10.
    expect(IDS.map((id) => place(id).x)).toEqual([0, 105, 210, 315]);
  });

  it('shows its tiles with their icon, name and badge', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />);
    expect(screen.getByText('WiFi code')).toBeTruthy();
    expect(screen.getByText('My room')).toBeTruthy();
    expect(within(screen.getByTestId('quick-action-room')).getByText('2', hidden)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'My room, 2' })).toBeTruthy();
  });

  it('is empty without items, and with one it has nothing to rearrange', async () => {
    await renderThemed(<QuickActionGrid items={[]} onReorder={() => undefined} />);
    expect(screen.getByTestId('quick-action-grid').children).toHaveLength(0);
    await screen.unmount();
    await renderThemed(<QuickActionGrid items={ITEMS.slice(0, 1)} onReorder={() => undefined} />);
    expect(() => pan('wifi')).toThrow();
    expect(screen.getByRole('button', { name: 'WiFi code' }).props.accessibilityActions).toBeUndefined();
  });
});

describe('pressing', () => {
  it('tells which tile was pressed', async () => {
    const onPress = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Exit pass' }));
    expect(onPress).toHaveBeenCalledWith('exit');
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe.each(SCHEMES)('in %s', (scheme, colors) => {
  it('draws each tile as a card of the theme\'s colour', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />, { scheme });
    expect(flat(screen.getByTestId('quick-action-cell-wifi', hidden).props.style).backgroundColor).toBe(colors.card);
    expect(flat(screen.getByTestId('quick-action-wifi').props.style).backgroundColor).toBe(colors.card);
  });
});

describe.each(SCHEMES)('brand accents in %s', (scheme) => {
  it('colours each tile by its icon, the colour of the app it opens (X-APP-10)', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />, { scheme });
    const gradientOf = (id: string) => (screen.getByTestId(`quick-action-${id}-icon`).children[0] as unknown as { props: { colors: string[] } }).props.colors;
    const accents = accentColorsFor(scheme);
    expect(gradientOf('wifi')).toEqual([accents.teal.from, accents.teal.to]);
    expect(gradientOf('exit')).toEqual([accents.teal.from, accents.teal.to]);
    expect(gradientOf('buggy')).toEqual([accents.sky.from, accents.sky.to]);
    expect(gradientOf('room')).toEqual([accents.coral.from, accents.coral.to]);
  });
});

describe('accessibility actions', () => {
  it('give a tile "Move left" and "Move right" where they make sense', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />);
    const actions = (name: string) => screen.getByRole('button', { name }).props.accessibilityActions;
    expect(actions('WiFi code')).toEqual([{ name: 'moveRight', label: 'Move right' }]);
    expect(actions('Exit pass')).toEqual([
      { name: 'moveLeft', label: 'Move left' },
      { name: 'moveRight', label: 'Move right' },
    ]);
    expect(actions('Buggy')).toEqual([
      { name: 'moveLeft', label: 'Move left' },
      { name: 'moveRight', label: 'Move right' },
    ]);
    expect(actions('My room, 2')).toEqual([{ name: 'moveLeft', label: 'Move left' }]);
  });

  it('are not offered when the grid cannot be rearranged', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />);
    expect(screen.getByRole('button', { name: 'Exit pass' }).props.accessibilityActions).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Exit pass' }).props.onAccessibilityAction).toBeUndefined();
  });

  it('move a tile, tell the screen reader where it went, tick a haptic and call onReorder', async () => {
    const onReorder = jest.fn();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} />);
    await layout();

    await act(async () => {
      screen.getByRole('button', { name: 'WiFi code' }).props.onAccessibilityAction({ nativeEvent: { actionName: 'moveRight' } });
    });
    await advance(duration.flip + 50);
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(['exit', 'wifi', 'buggy', 'room']);
    expect(announce).toHaveBeenCalledWith('WiFi code moved to position 2 of 4');
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    // And the tiles are where the announcement says.
    expect(place('exit').x).toBe(0);
    expect(place('wifi').x).toBe(90);
  });

  it('move a tile left, and keep working from the new order', async () => {
    const onReorder = jest.fn();
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} />);
    await layout();
    const run = (name: string, action: string) =>
      act(async () => {
        screen.getByRole('button', { name }).props.onAccessibilityAction({ nativeEvent: { actionName: action } });
      });
    await run('My room, 2', 'moveLeft');
    expect(onReorder).toHaveBeenLastCalledWith(['wifi', 'exit', 'room', 'buggy']);
    // The grid shows the new order at once, with the parent's items still in the old one: the room tile can go left
    // again, and its actions have followed it.
    await run('My room, 2', 'moveLeft');
    expect(onReorder).toHaveBeenLastCalledWith(['wifi', 'room', 'exit', 'buggy']);
    await advance(duration.flip + 50);
    // The order is now wifi, room, exit, buggy.
    expect(IDS.map((id) => place(id).x)).toEqual([0, 180, 270, 90]);
  });

  it('ignore an action that has nowhere to go and an action they do not know', async () => {
    const onReorder = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} />);
    await act(async () => {
      screen.getByRole('button', { name: 'WiFi code' }).props.onAccessibilityAction({ nativeEvent: { actionName: 'moveLeft' } });
      screen.getByRole('button', { name: 'WiFi code' }).props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } });
    });
    expect(onReorder).not.toHaveBeenCalled();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
  });
});

describe('dragging', () => {
  it('lifts a tile after the long press: it scales to 1.08, throws a shadow, plays a light haptic and dims the others', async () => {
    const onDragChange = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} onDragChange={onDragChange} />);
    await layout();
    expect(QUICK_ACTION_LIFT_MS).toBe(380);
    expect(QUICK_ACTION_LIFT_SCALE).toBe(1.08);
    expect(place('wifi')).toMatchObject({ scale: 1, opacity: 1, zIndex: 0, shadow: 0 });

    await lift('exit');
    await advance(duration.fade + 50);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
    expect(onDragChange).toHaveBeenCalledWith(true);
    expect(place('exit')).toMatchObject({ scale: 1.08, opacity: 1, zIndex: 3 });
    expect(place('exit').shadow).toBeCloseTo(0.24, 2);
    expect(place('wifi').opacity).toBeCloseTo(0.8, 2);
    expect(place('buggy').opacity).toBeCloseTo(0.8, 2);
    expect(place('buggy')).toMatchObject({ scale: 1, zIndex: 0, shadow: 0 });
    await release('exit');
  });

  it('throws a deeper shadow in dark', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />, { scheme: 'dark' });
    await layout();
    await lift('exit');
    await advance(duration.fade + 50);
    expect(place('exit').shadow).toBeCloseTo(0.48, 2);
    await release('exit');
  });

  it('carries the lifted tile with the finger and slides the tiles it passes aside, with a selection haptic for each swap', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />);
    await layout();
    await lift('wifi');
    await move('wifi', 100);
    await advance(duration.flip + 50);
    // 100 pt right puts the tile's centre over the second slot: exit moves into the first.
    expect(place('wifi').x).toBe(100);
    expect([place('exit').x, place('buggy').x, place('room').x]).toEqual([0, 180, 270]);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

    // Further, over the third slot: another swap.
    await move('wifi', 190);
    await advance(duration.flip + 50);
    expect(place('wifi').x).toBe(190);
    expect([place('exit').x, place('buggy').x, place('room').x]).toEqual([0, 90, 270]);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);

    // Back over the first slot: the tiles return, and that is a swap too.
    await move('wifi', 10);
    await advance(duration.flip + 50);
    expect([place('exit').x, place('buggy').x, place('room').x]).toEqual([90, 180, 270]);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(3);
    await release('wifi');
  });

  it('glides the tiles aside rather than jumping them', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />);
    await layout();
    await lift('wifi');
    await move('wifi', 100);
    await advance(duration.flip / 3);
    const middle = place('exit').x;
    expect(middle).toBeLessThan(90);
    expect(middle).toBeGreaterThan(0);
    await advance(duration.flip);
    expect(place('exit').x).toBe(0);
    await release('wifi');
  });

  it('plays no selection haptic while the tile stays over its own slot', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />);
    await layout();
    await lift('exit');
    await move('exit', 20);
    await move('exit', -20);
    await move('exit', 30);
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    await release('exit');
  });

  it('plays the swap haptics of a whole drag, in one go', async () => {
    const onReorder = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} />);
    await layout();
    await fling('wifi', [100], [190], [10]);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(3);
    // Let go over the slot it started in: nothing changed.
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('follows the finger sideways and only a fifth as far up and down on a one-row grid', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />);
    await layout();
    await lift('exit');
    await move('exit', 10, 50);
    expect(place('exit')).toMatchObject({ x: 100, y: 10 });
    await release('exit');
  });

  it('follows the finger all the way on a grid of several rows', async () => {
    const eight: QuickActionItem[] = [...ITEMS, ...ITEMS.map((item) => ({ ...item, id: `${item.id}2` }))];
    await renderThemed(<QuickActionGrid items={eight} onReorder={() => undefined} />);
    await layout();
    await lift('wifi');
    await move('wifi', 0, 60);
    expect(place('wifi')).toMatchObject({ x: 0, y: 60 });
    // Over the first slot of the second row: the tile takes it and everything in between moves up one, wifi2 into the
    // last slot of the first row.
    await move('wifi', 0, 104);
    await release('wifi');
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(place('wifi')).toMatchObject({ x: 0, y: 104 });
    expect(place('exit')).toMatchObject({ x: 0, y: 0 });
    expect(place('wifi2')).toMatchObject({ x: 270, y: 0 });
  });

  it('settles into its slot in 300 ms when let go, and then reports the new order once', async () => {
    const onReorder = jest.fn();
    const onDragChange = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} onDragChange={onDragChange} />);
    await layout();
    await lift('wifi');
    await move('wifi', 100);
    await release('wifi');
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(['exit', 'wifi', 'buggy', 'room']);
    expect(onDragChange).toHaveBeenLastCalledWith(false);
    // Let go at x = 100, the slot is at 90: on its way there, the tile is not held any more.
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(place('wifi')).toMatchObject({ x: 90, y: 0, scale: 1, zIndex: 0, shadow: 0 });
    expect(place('exit')).toMatchObject({ x: 0, opacity: 1 });
    expect(place('buggy').opacity).toBe(1);
    expect(QUICK_ACTION_SETTLE_MS).toBe(300);
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  it('eases into place rather than jumping', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />);
    await layout();
    await lift('wifi');
    await move('wifi', 100);
    await release('wifi');
    await advance(QUICK_ACTION_SETTLE_MS / 3);
    const middle = place('wifi').x;
    expect(middle).toBeLessThan(100);
    expect(middle).toBeGreaterThanOrEqual(89);
    await advance(QUICK_ACTION_SETTLE_MS);
    expect(place('wifi').x).toBe(90);
  });

  it('reports nothing when a tile is put back where it was', async () => {
    const onReorder = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} />);
    await layout();
    await fling('exit', [30]);
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(onReorder).not.toHaveBeenCalled();
    expect(place('exit').x).toBe(90);
  });

  it('can move a tile to the far end, and the others each move up one place', async () => {
    const onReorder = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} />);
    await layout();
    await fling('wifi', [400]);
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(onReorder).toHaveBeenCalledWith(['exit', 'buggy', 'room', 'wifi']);
    expect(IDS.map((id) => place(id).x)).toEqual([270, 0, 90, 180]);
  });

  it('does nothing for a gesture that never lifted, such as a swipe that began before the 380 ms', async () => {
    const onReorder = jest.fn();
    const onDragChange = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} onDragChange={onDragChange} />);
    await layout();
    await release('exit', false);
    await advance(500);
    expect(onReorder).not.toHaveBeenCalled();
    expect(onDragChange).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    expect(place('exit')).toMatchObject({ x: 90, scale: 1 });
  });

  it('puts every tile back, and reports nothing, when the system cancels a drag', async () => {
    const onReorder = jest.fn();
    const onDragChange = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} onDragChange={onDragChange} />);
    await layout();
    await lift('wifi');
    await move('wifi', 100);
    await advance(duration.flip + 50);
    expect(place('exit').x).toBe(0);
    await release('wifi', false);
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(onReorder).not.toHaveBeenCalled();
    expect(onDragChange).toHaveBeenLastCalledWith(false);
    expect(IDS.map((id) => place(id).x)).toEqual([0, 90, 180, 270]);
  });

  it('ignores moves that come after it was put down', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} />);
    await layout();
    await lift('wifi');
    await release('wifi');
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    await move('wifi', 200);
    expect(place('wifi').x).toBe(0);
  });

  it('lifts only one tile at a time: a second finger on another tile does nothing, and both end at rest', async () => {
    const onReorder = jest.fn();
    const onDragChange = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={onReorder} onDragChange={onDragChange} />);
    await layout();
    await lift('wifi');
    await advance(duration.fade + 50);
    // A second finger rests on another tile for the long press while the first is still held.
    await lift('buggy');
    await move('buggy', 90);
    await advance(duration.fade + 50);
    expect(place('buggy')).toMatchObject({ x: 180, scale: 1, zIndex: 0, shadow: 0 });
    expect(place('wifi')).toMatchObject({ scale: 1.08, zIndex: 3 });
    expect(onDragChange).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);

    await release('wifi');
    await release('buggy');
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    for (const [index, id] of IDS.entries()) {
      expect(place(id)).toMatchObject({ x: index * 90, y: 0, scale: 1, zIndex: 0, shadow: 0, opacity: 1 });
    }
    expect(onDragChange.mock.calls).toEqual([[true], [false]]);
    expect(onReorder).not.toHaveBeenCalled();

    // The grid is free again: the second tile can now be lifted on its own.
    await lift('buggy');
    await advance(duration.fade + 50);
    expect(place('buggy')).toMatchObject({ scale: 1.08, zIndex: 3 });
    await release('buggy');
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(place('buggy')).toMatchObject({ x: 180, scale: 1, zIndex: 0 });
    expect(onDragChange).toHaveBeenLastCalledWith(false);
  });

  it('puts the first tile down even when the second finger lets go first', async () => {
    const onDragChange = jest.fn();
    await renderThemed(<QuickActionGrid items={ITEMS} onReorder={() => undefined} onDragChange={onDragChange} />);
    await layout();
    await lift('wifi');
    await move('wifi', 100);
    await lift('exit');
    await release('exit');
    await advance(Math.max(duration.fade, duration.flip) + 50);
    // The first drag is still going: its tile is still lifted, and still moves the others.
    expect(place('wifi')).toMatchObject({ x: 100, scale: 1.08, zIndex: 3 });
    expect(place('exit')).toMatchObject({ x: 0, scale: 1, zIndex: 0 });
    await release('wifi');
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(place('wifi')).toMatchObject({ x: 90, scale: 1, zIndex: 0 });
    expect(place('exit')).toMatchObject({ x: 0, scale: 1, zIndex: 0 });
    expect(onDragChange.mock.calls).toEqual([[true], [false]]);
  });

  it('cannot be dragged without onReorder', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />);
    expect(() => pan('wifi')).toThrow();
  });
});

describe('under Reduce Motion', () => {
  it('lifts without scaling, follows the finger, and the other tiles change place at once', async () => {
    setSystemReduceMotion(true);
    const onReorder = jest.fn();
    await render(themed(<QuickActionGrid items={ITEMS} onReorder={onReorder} />, { reduceMotion: true }));
    await layout();
    await lift('wifi');
    await move('wifi', 100);
    await advance(duration.fade + 50);
    expect(place('wifi')).toMatchObject({ scale: 1, x: 100, zIndex: 3 });
    // The shadow still says it is held.
    expect(place('wifi').shadow).toBeGreaterThan(0);
    // The neighbour is already in its new place, without a glide.
    expect(place('exit').x).toBe(0);
    await release('wifi');
    await advance(duration.fade + 50);
    expect(place('wifi')).toMatchObject({ x: 90, scale: 1 });
    expect(onReorder).toHaveBeenCalledWith(['exit', 'wifi', 'buggy', 'room']);
  });
});

describe('when the parent decides', () => {
  const tree = (items: QuickActionItem[], onReorder = jest.fn()) => (
    <ThemeProvider scheme="light" reduceMotion={false} reduceTransparency={false}>
      <QuickActionGrid items={items} onReorder={onReorder} />
    </ThemeProvider>
  );

  it('keeps the new order when the parent hands the same order back', async () => {
    const onReorder = jest.fn();
    const view = await render(tree(ITEMS, onReorder));
    await layout();
    await fling('wifi', [100]);
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    const reordered = ['exit', 'wifi', 'buggy', 'room'].map((id) => ITEMS.find((item) => item.id === id)!);
    await view.rerender(tree(reordered, onReorder));
    await advance(duration.flip + 50);
    expect(IDS.map((id) => place(id).x)).toEqual([90, 0, 180, 270]);
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  it('glides the tiles back when the parent undoes the order it applied, as a rejected save does', async () => {
    const onReorder = jest.fn();
    const view = await render(tree(ITEMS, onReorder));
    await layout();
    await fling('wifi', [100]);
    await advance(QUICK_ACTION_SETTLE_MS + 50);
    expect(place('wifi').x).toBe(90);
    // The parent applies the new order at once (an optimistic update) ...
    const reordered = ['exit', 'wifi', 'buggy', 'room'].map((id) => ITEMS.find((item) => item.id === id)!);
    await view.rerender(tree(reordered, onReorder));
    await advance(duration.flip + 50);
    expect(IDS.map((id) => place(id).x)).toEqual([90, 0, 180, 270]);
    // ... and the save is rejected, so it gives the first order again.
    await view.rerender(tree([...ITEMS], onReorder));
    await advance(duration.flip + 50);
    expect(IDS.map((id) => place(id).x)).toEqual([0, 90, 180, 270]);
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  it('takes a new order from outside', async () => {
    const view = await render(tree(ITEMS));
    await layout();
    await view.rerender(tree([ITEMS[3], ITEMS[2], ITEMS[1], ITEMS[0]]));
    await advance(duration.flip + 50);
    expect(IDS.map((id) => place(id).x)).toEqual([270, 180, 90, 0]);
  });

  it('adds and removes tiles', async () => {
    const view = await render(tree(ITEMS));
    await layout();
    await view.rerender(tree([ITEMS[0], ITEMS[2]]));
    await advance(duration.flip + 50);
    expect(screen.queryByText('Exit pass')).toBeNull();
    expect(place('wifi').x).toBe(0);
    expect(place('buggy').x).toBe(90);
    expect(flat(screen.getByTestId('quick-action-grid').props.style).height).toBe(94);
    await view.rerender(tree([ITEMS[0], ITEMS[2], { id: 'trip', label: 'Trips', icon: 'map' }]));
    await advance(duration.flip + 50);
    expect(place('trip').x).toBe(180);
  });
});

describe('text size', () => {
  /** A tile's icon and name report their own height; the tile adds 8 pt above and below. */
  const measure = (id: string, contentHeight: number) =>
    act(async () => {
      screen
        .getByTestId(`quick-action-${id}-content`, hidden)
        .props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 72, height: contentHeight } } });
    });
  const gridHeight = () => flat(screen.getByTestId('quick-action-grid').props.style).height;

  it('gives every tile the height of the tallest, so a long name makes the whole row taller', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />);
    await layout();
    await measure('buggy', 114);
    await advance(30);
    expect(gridHeight()).toBe(130);
    expect(flat(screen.getByTestId('quick-action-cell-wifi', hidden).props.style).minHeight).toBe(130);
  });

  it('shrinks again when the tallest name needs less room, as when the text gets smaller', async () => {
    await renderThemed(<QuickActionGrid items={ITEMS} />);
    await layout();
    await measure('buggy', 114);
    await measure('wifi', 90);
    expect(gridHeight()).toBe(130);
    await measure('buggy', 80);
    expect(gridHeight()).toBe(106);
    await measure('wifi', 60);
    expect(gridHeight()).toBe(96);
    await measure('buggy', 60);
    // Never below the 94 pt of the mockup.
    expect(gridHeight()).toBe(94);
  });

  it('forgets the height of a tile that has gone', async () => {
    const tree = (items: QuickActionItem[]) => (
      <ThemeProvider scheme="light" reduceMotion={false} reduceTransparency={false}>
        <QuickActionGrid items={items} />
      </ThemeProvider>
    );
    const view = await render(tree(ITEMS));
    await layout();
    await measure('buggy', 114);
    expect(gridHeight()).toBe(130);
    await view.rerender(tree(ITEMS.filter((item) => item.id !== 'buggy')));
    expect(gridHeight()).toBe(94);
    expect(flat(screen.getByTestId('quick-action-cell-wifi', hidden).props.style).minHeight).toBe(94);
  });
});
