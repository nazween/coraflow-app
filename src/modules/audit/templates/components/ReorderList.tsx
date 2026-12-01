/**
 * A vertical list whose rows are dragged by a grip at their start (task C-APP-AUD-04): the sections of the template builder, and the
 * questions inside a section. Its sibling is the Home quick-action list (`modules/home/extras/ReorderList`), which lays its rows on a
 * fixed grid; here every row is as tall as its content, at any text size.
 *
 * The rows stay in the ordinary layout, in the order React last committed. A drag only moves them with a translation: the held row
 * follows the finger, and the rows it passes slide by the height of the held row. When the row is let go, the list asks for the new
 * order (`onMove`), React commits it, and every translation goes back to 0 in the same step, so nothing jumps.
 *
 * Dragging is one way to reorder. A screen reader never reaches a grip: the rows offer Move up and Move down as actions of their own.
 */
import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

/** How long a finger rests on a grip before the row lifts. Short: the grip is made for dragging. */
export const REORDER_LIFT_MS = duration.fade;
/** The lifted row's scale, and how long a row takes to settle into its place when let go. */
export const REORDER_LIFT_SCALE = 1.03;
export const REORDER_SETTLE_MS = duration.morph;
/** How much the other rows are dimmed while one is held. */
const DIM = 0.2;
/** The three short bars of a grip. */
const GRIP_BAR = { width: 18, height: 2.5, gap: 4 } as const;

export interface ReorderListProps {
  testID: string;
  /** The keys of the rows, in order. */
  order: readonly string[];
  /** False hides the grips and stops the drags (one row only, or a list that cannot be changed). */
  enabled: boolean;
  /** The row is let go on another place: its key and the place it now has. */
  onMove: (key: string, toIndex: number) => void;
  /** Told when a row is lifted (true) and put down (false), so the screen can stop its scroll meanwhile. */
  onDragChange?: (dragging: boolean) => void;
  /** Draws one row. `grip` goes at the start of it. */
  children: (key: string, position: number, grip: React.ReactNode) => React.ReactNode;
}

interface Shared {
  /** The order as it is shown: the committed one, or the one a drag is trying out. */
  order: SharedValue<string[]>;
  /** The order React last committed: where the rows sit without a translation. */
  committed: SharedValue<string[]>;
  /** The order when the drag began. */
  base: SharedValue<string[]>;
  heights: SharedValue<Record<string, number>>;
  /** The key of the row being held, or ''. */
  active: SharedValue<string>;
  reordering: SharedValue<number>;
}

/** Where the top of a row is when the rows are laid out in this order. */
function topOf(key: string, order: string[], heights: Record<string, number>): number {
  'worklet';
  let top = 0;
  for (let index = 0; index < order.length; index += 1) {
    const current = order[index];
    if (current === key) break;
    top += heights[current] ?? 0;
  }
  return top;
}

/** The height of everything in this order. */
function heightOf(order: string[], heights: Record<string, number>): number {
  'worklet';
  let total = 0;
  for (let index = 0; index < order.length; index += 1) total += heights[order[index]] ?? 0;
  return total;
}

/**
 * The place a point is over: how many of the other rows have their middle above it. `order` is the order the drag began with, and the
 * held row (`key`) is left out of the count.
 */
function slotAt(point: number, order: string[], heights: Record<string, number>, key: string): number {
  'worklet';
  let top = 0;
  let slot = 0;
  for (let index = 0; index < order.length; index += 1) {
    const current = order[index];
    if (current === key) continue;
    const height = heights[current] ?? 0;
    if (point > top + height / 2) slot += 1;
    top += height;
  }
  return slot;
}

/** `order` with `key` taken out and put at `slot`. */
function withSlot(order: string[], key: string, slot: number): string[] {
  'worklet';
  const others: string[] = [];
  for (let index = 0; index < order.length; index += 1) {
    if (order[index] !== key) others.push(order[index]);
  }
  others.splice(slot, 0, key);
  return others;
}

function sameOrder(first: string[], second: string[]): boolean {
  'worklet';
  if (first.length !== second.length) return false;
  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) return false;
  }
  return true;
}

interface RowProps {
  rowKey: string;
  position: number;
  shared: Shared;
  testID: string;
  enabled: boolean;
  reduceMotion: boolean;
  render: ReorderListProps['children'];
  onLift: () => void;
  onStep: () => void;
  onDrop: (key: string, final: string[]) => void;
}

const neighbour = { duration: duration.flip, easing: easing.ease, reduceMotion: ReduceMotion.Never };
const settle = { duration: REORDER_SETTLE_MS, easing: easing.springSoft, reduceMotion: ReduceMotion.Never };
const fade = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/** The grip: three short bars in a 44 pt square. It is for a finger, so a screen reader skips it. */
function Grip({ testID }: { testID: string }) {
  const { color, space } = useTheme();
  return (
    <View testID={testID} style={{ width: space.hit, height: space.hit, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ gap: GRIP_BAR.gap }}>
        {[0, 1, 2].map((bar) => (
          <View key={bar} style={{ width: GRIP_BAR.width, height: GRIP_BAR.height, borderRadius: GRIP_BAR.height / 2, backgroundColor: color.muted }} />
        ))}
      </View>
    </View>
  );
}

/** One row: laid out by React, moved by its own grip. */
function ReorderRow({ rowKey, position, shared, testID, enabled, reduceMotion, render, onLift, onStep, onDrop }: RowProps) {
  const { order, committed, base, heights, active, reordering } = shared;
  // How far the row is from the place React gave it.
  const y = useSharedValue(0);
  const lift = useSharedValue(0);
  // True while this row is lifted by its own gesture: whatever lifted a row always puts that same row down.
  const held = useSharedValue(false);

  // React committed another order: the row's own place changed, so the translation goes back to 0 at once, without a glide.
  useAnimatedReaction(
    () => committed.value,
    () => {
      if (active.value === rowKey) return;
      y.set(topOf(rowKey, order.value, heights.value) - topOf(rowKey, committed.value, heights.value));
    },
  );

  // The shown order changed (a drag trying another place) or a row changed height: glide to the place, unless this row is the held one.
  useAnimatedReaction(
    () => (active.value === rowKey ? null : topOf(rowKey, order.value, heights.value) - topOf(rowKey, committed.value, heights.value)),
    (shift, previous) => {
      if (shift === null) return;
      if (reduceMotion || previous === null) y.set(shift);
      else y.set(withTiming(shift, neighbour));
    },
  );

  // The worklets read shared values and the stable callbacks below; rebuild only when one of these changes.
  const pan = useMemo(
    () =>
      enabled
        ? Gesture.Pan()
            .withTestId(`${testID}-pan-${rowKey}`)
            .activateAfterLongPress(REORDER_LIFT_MS)
            .onStart(() => {
              // One row at a time: a long press on another grip while one row is held does nothing.
              if (active.value !== '' && active.value !== rowKey) return;
              held.set(true);
              active.set(rowKey);
              base.set(order.value);
              lift.set(withTiming(1, fade));
              reordering.set(withTiming(1, fade));
              scheduleOnRN(onLift);
            })
            .onUpdate((event) => {
              if (!held.value || active.value !== rowKey) return;
              const started = base.value;
              const size = heights.value;
              const own = size[rowKey] ?? 0;
              const top = Math.max(0, Math.min(heightOf(started, size) - own, topOf(rowKey, started, size) + event.translationY));
              y.set(top - topOf(rowKey, committed.value, size));
              // The middle of the row decides which place it is over.
              const next = withSlot(started, rowKey, slotAt(top + own / 2, started, size, rowKey));
              if (!sameOrder(next, order.value)) {
                order.set(next);
                scheduleOnRN(onStep);
              }
            })
            .onFinalize((_event, success) => {
              if (!held.value) return;
              held.set(false);
              // Only the drag that holds the list's `active` changes the order and tells the screen; a row that lifted always goes down.
              const owner = active.value === rowKey;
              let final = order.value;
              if (owner) {
                active.set('');
                // A gesture the system cancelled (a call, another view taking the touch) puts the row back where it began.
                final = success ? order.value : base.value;
                order.set(final);
              }
              const shift = topOf(rowKey, final, heights.value) - topOf(rowKey, committed.value, heights.value);
              y.set(reduceMotion ? shift : withTiming(shift, settle));
              lift.set(withTiming(0, reduceMotion ? fade : settle));
              if (owner) {
                reordering.set(withTiming(0, fade));
                scheduleOnRN(onDrop, rowKey, final);
              }
            })
        : Gesture.Pan().enabled(false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, reduceMotion, rowKey, testID, order, committed, base, heights, active, reordering, onLift, onStep, onDrop],
  );

  const style = useAnimatedStyle(() => ({
    zIndex: lift.value > 0 ? 10 : 0,
    opacity: active.value === rowKey ? 1 : 1 - DIM * reordering.value,
    transform: [{ translateY: y.value }, { scale: reduceMotion ? 1 : 1 + (REORDER_LIFT_SCALE - 1) * lift.value }],
  }));

  const measure = (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    if (heights.get()[rowKey] !== height) heights.set({ ...heights.get(), [rowKey]: height });
  };

  const grip = enabled ? (
    <GestureDetector gesture={pan}>
      <Animated.View>
        <Grip testID={`${testID}-grip-${rowKey}`} />
      </Animated.View>
    </GestureDetector>
  ) : null;

  return (
    <Animated.View testID={`${testID}-row-${rowKey}`} onLayout={measure} style={style}>
      {render(rowKey, position, grip)}
    </Animated.View>
  );
}

/**
 * The rows in `order`. While a row is held the screen should stop its scroll (`onDragChange`), because this list sits in an ordinary
 * ScrollView: the drag and the scroll would otherwise both answer the same finger.
 */
export function ReorderList({ testID, order, enabled, onMove, onDragChange, children }: ReorderListProps) {
  const reduceMotion = useReducedMotion();
  // Made once; their contents follow the props in the effects below.
  const shown = useSharedValue<string[]>([...order]);
  const committed = useSharedValue<string[]>([...order]);
  const base = useSharedValue<string[]>([...order]);
  const heights = useSharedValue<Record<string, number>>({});
  const active = useSharedValue<string>('');
  const reordering = useSharedValue<number>(0);
  const shared: Shared = { order: shown, committed, base, heights, active, reordering };

  // React committed an order: it is where the rows sit now, and (outside a drag) what is shown.
  useLayoutEffect(() => {
    committed.set([...order]);
    if (active.value === '') {
      shown.set([...order]);
      base.set([...order]);
    }
  }, [order, committed, shown, base, active]);

  // A row that left the list takes its height with it.
  useLayoutEffect(() => {
    const keys = new Set(order);
    const size = heights.value;
    if (Object.keys(size).some((key) => !keys.has(key))) {
      const kept: Record<string, number> = {};
      for (const key of order) if (size[key] !== undefined) kept[key] = size[key] ?? 0;
      heights.set(kept);
    }
  }, [order, heights]);

  // The gestures call these on the JS thread; they are stable and read the latest order through a ref.
  const latest = useRef({ order, onMove, onDragChange });
  useLayoutEffect(() => {
    latest.current = { order, onMove, onDragChange };
  });

  const onLift = useCallback(() => {
    void haptic('light');
    latest.current.onDragChange?.(true);
  }, []);
  const onStep = useCallback(() => {
    void haptic('selection');
  }, []);
  const onDrop = useCallback(
    (key: string, final: string[]) => {
      latest.current.onDragChange?.(false);
      const to = final.indexOf(key);
      if (to >= 0 && to !== latest.current.order.indexOf(key)) latest.current.onMove(key, to);
    },
    [],
  );

  return (
    <View testID={testID}>
      {order.map((key, position) => (
        <ReorderRow
          key={key}
          rowKey={key}
          position={position}
          shared={shared}
          testID={testID}
          enabled={enabled && order.length > 1}
          reduceMotion={reduceMotion}
          render={children}
          onLift={onLift}
          onStep={onStep}
          onDrop={onDrop}
        />
      ))}
    </View>
  );
}
