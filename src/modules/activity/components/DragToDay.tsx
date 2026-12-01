import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { MonthGridHandle } from '@/features/datetime';
import { Text, haptic, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import type { Activity } from '../types';

/** How long a finger must rest on a row before it lifts: the mockup's 380 ms, as the Home tiles. */
export const LIFT_MS = 380;
/** The row dims to this much while its copy follows the finger. */
const LIFTED_OPACITY = 0.45;
const LIFTED_SCALE = 1.02;
/** The size of the card that follows the finger, and how far above the finger it floats so the finger does not hide it. */
const GHOST_WIDTH = 220;
const GHOST_HEIGHT = 44;
const GHOST_LIFT = 20;

const timing = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/** What the layer that draws the dragged card shares with the rows that start a drag. */
export interface GhostController {
  /** The finger, in window coordinates. Written on the UI thread by the rows. */
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** 0 while nothing is dragged, 1 while a row is. */
  on: SharedValue<number>;
  /** The words on the card: the dragged activity's title. */
  label: string;
  setLabel: (label: string) => void;
  /** Measures where the layer is in the window. A row calls it when a drag starts. */
  measure: () => void;
  /** The layer says how to measure it. */
  register: (measure: () => void) => void;
}

/** The state of the drag layer. The screen creates one, renders `<DragGhost controller>` over its content and gives it to the rows. */
export function useDragGhost(): GhostController {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const on = useSharedValue(0);
  const [label, setLabel] = useState('');
  const measurer = useRef<() => void>(() => {});
  const measure = useCallback(() => measurer.current(), []);
  const register = useCallback((next: () => void) => {
    measurer.current = next;
  }, []);
  return useMemo(() => ({ x, y, on, label, setLabel, measure, register }), [x, y, on, label, measure, register]);
}

/**
 * The card that follows the finger while an activity is dragged. It fills the screen it is placed over, takes no touch and is
 * hidden from a screen reader (the drag is for sighted users; "Move to..." is the way for everyone else).
 */
export function DragGhost({ controller }: { controller: GhostController }) {
  const { color, radius, shadow } = useTheme();
  const root = useRef<View>(null);
  const originX = useSharedValue(0);
  const originY = useSharedValue(0);

  const measure = useCallback(() => {
    const node = root.current;
    if (!node || typeof node.measureInWindow !== 'function') return;
    node.measureInWindow((x, y) => {
      originX.set(x);
      originY.set(y);
    });
  }, [originX, originY]);
  const { register } = controller;
  useEffect(() => {
    register(measure);
  }, [register, measure]);

  const style = useAnimatedStyle(() => ({
    opacity: controller.on.value,
    transform: [
      { translateX: controller.x.value - originX.value - GHOST_WIDTH / 2 },
      { translateY: controller.y.value - originY.value - GHOST_HEIGHT - GHOST_LIFT },
      { scale: 0.92 + 0.08 * controller.on.value },
    ],
  }));

  return (
    <View
      ref={root}
      collapsable={false}
      pointerEvents="none"
      onLayout={measure}
      style={StyleSheet.absoluteFill}
      testID="activity-drag-layer"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View
        testID="activity-drag-card"
        style={[
          styles.ghost,
          { backgroundColor: color.card, borderRadius: radius.card, borderColor: color.skyInk, ...shadow.glassBar },
          style,
        ]}
      >
        <Text role="callout" numberOfLines={1}>
          {controller.label}
        </Text>
      </Animated.View>
    </View>
  );
}

interface DragSource {
  activity: Activity;
  grid: React.RefObject<MonthGridHandle | null>;
  ghost: GhostController;
  onHover: (day: string | null) => void;
  onDrop: (activity: Activity, day: string) => void;
}

/**
 * The JavaScript half of one row's drag: what to do when it starts, when the finger moves and when it ends. The gesture runs on
 * the UI thread and hands over to these three through `scheduleOnRN`.
 */
function createDragSession() {
  let source: DragSource | null = null;
  let dragging = false;
  let over: string | null = null;

  const set = (next: DragSource) => {
    source = next;
  };

  const begin = () => {
    if (!source) return;
    dragging = true;
    over = null;
    source.ghost.setLabel(source.activity.title);
    source.ghost.measure();
    void haptic('light');
    void source.grid.current?.refreshFrame();
  };

  const move = (x: number, y: number) => {
    if (!dragging || !source) return;
    const day = source.grid.current?.dayAt(x, y) ?? null;
    if (day === over) return;
    over = day;
    if (day !== null) void haptic('selection');
    source.onHover(day);
  };

  const finish = (x: number, y: number, success: boolean) => {
    if (!dragging || !source) return;
    dragging = false;
    const { activity, grid, onHover, onDrop } = source;
    const day = success ? (grid.current?.dayAt(x, y) ?? null) : null;
    over = null;
    onHover(null);
    if (day !== null) {
      void haptic('medium');
      onDrop(activity, day);
    }
  };

  return { set, begin, move, finish };
}

export interface DragToDayProps {
  /** The activity this row stands for. */
  activity: Activity;
  /** False for a person who may not move it, a row that waits to be sent, or Reduce Motion (the row then does not travel at all). */
  enabled: boolean;
  /** The month grid, to find the day under the finger. */
  grid: React.RefObject<MonthGridHandle | null>;
  ghost: GhostController;
  /** The day under the finger changed (null: the finger is not over a day). The grid shows it as the day the row would land on. */
  onHover: (day: string | null) => void;
  /** The finger was lifted over a day. Not called when the touch was taken away, or for a lift outside the grid. */
  onDrop: (activity: Activity, day: string) => void;
  children: React.ReactNode;
}

/**
 * Makes a row draggable onto a day of the month grid (ACT-07): hold it for 380 ms until it lifts (a light haptic, the row dims
 * and a card with its title follows the finger), drag over the grid (a selection haptic for each day the finger crosses, the
 * grid rings the day under it), let go (a medium haptic and `onDrop` with the day). Lifting the finger outside the grid, or the
 * system taking the touch away, drops nothing.
 *
 * It is a long press and then a pan, in one gesture (`activateAfterLongPress`), so a tap on the row, and a scroll that starts
 * on it, still work. The row does not travel itself: a copy does, in the layer drawn by the screen (`DragGhost`), so nothing
 * clips it on its way from the list up to the grid.
 */
export function DragToDay({ activity, enabled, grid, ghost, onHover, onDrop, children }: DragToDayProps) {
  const { x, y, on } = ghost;
  const lifted = useSharedValue(0);

  // What happens on the JavaScript side of the gesture is kept in one object made once, so that the gesture below is not built
  // again for each render. It reads the newest props through `set`.
  const session = useMemo(() => createDragSession(), []);
  useEffect(() => {
    session.set({ activity, grid, ghost, onHover, onDrop });
  });

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId(`activity-drag-${activity.id}`)
        .enabled(enabled)
        .activateAfterLongPress(LIFT_MS)
        .onStart((event) => {
          x.set(event.absoluteX);
          y.set(event.absoluteY);
          on.set(withTiming(1, timing));
          lifted.set(withTiming(1, timing));
          scheduleOnRN(session.begin);
        })
        .onUpdate((event) => {
          x.set(event.absoluteX);
          y.set(event.absoluteY);
          scheduleOnRN(session.move, event.absoluteX, event.absoluteY);
        })
        .onFinalize((event, success) => {
          on.set(withTiming(0, timing));
          lifted.set(withTiming(0, timing));
          scheduleOnRN(session.finish, event.absoluteX, event.absoluteY, success);
        }),
    [activity.id, enabled, x, y, on, lifted, session],
  );

  const style = useAnimatedStyle(() => ({
    opacity: 1 - (1 - LIFTED_OPACITY) * lifted.value,
    transform: [{ scale: 1 + (LIFTED_SCALE - 1) * lifted.value }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View testID={`activity-drag-row-${activity.id}`} style={style}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  ghost: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: GHOST_WIDTH,
    minHeight: GHOST_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1.5,
  },
});
