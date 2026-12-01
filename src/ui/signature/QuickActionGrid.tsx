import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, View, useWindowDimensions, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { IconName } from '@/ui/Icon';
import { duration, easing, haptic, useTheme } from '@/ui/theme';

import { QUICK_ACTION_MIN_HEIGHT, QuickActionTile } from './QuickActionTile';
import {
  cellWidthFor,
  gridHeight,
  moveKeyBy,
  moveSlots,
  nearestSlot,
  orderFromSlots,
  sameOrder,
  slotOrigin,
  slotsFromOrder,
  type GridGeometry,
  type Slots,
} from './reorder';

/** How long a finger must rest on a tile before it lifts (the mockup's 380 ms). */
export const QUICK_ACTION_LIFT_MS = 380;
/** The lifted tile's scale (1.08), and how long it takes to settle into its slot when let go (300 ms). */
export const QUICK_ACTION_LIFT_SCALE = 1.08;
export const QUICK_ACTION_SETTLE_MS = 300;
/** The other tiles dim to 80 % while one is held. */
const DIM = 0.2;
/** On a one-row grid the held tile follows the finger sideways and only a fifth as far up and down. */
const ROW_DAMPING = 0.2;
/** The lifted tile's shadow, from the mockup's "0 16px 30px rgba(11,59,74,.24)": opacity, radius and Android elevation. */
const LIFT_SHADOW = { opacity: 0.24, radius: 15, offsetY: 16, elevation: 12 } as const;

export interface QuickActionItem {
  /** Stable key. `onReorder` hands the keys back in the new order. */
  id: string;
  label: string;
  icon: IconName;
  badge?: number;
  disabled?: boolean;
  /** Default: the label. */
  accessibilityLabel?: string;
}

export interface QuickActionGridProps {
  items: readonly QuickActionItem[];
  onPress?: (id: string) => void;
  /**
   * Called with every id in its new order when a tile is dropped on another place, or moved with the accessibility
   * actions. Giving it turns rearranging on: hold a tile for 380 ms, drag it, let go. The grid shows the new order at
   * once. The parent should then apply it to `items`; to undo it (a rejected save) it passes the previous order again,
   * and the tiles glide back. A change of the items' order from outside always replaces what the grid shows.
   */
  onReorder?: (order: string[]) => void;
  /** Told when a tile is lifted (true) and put down (false), so a screen can stop its scroll view while it is held. */
  onDragChange?: (dragging: boolean) => void;
  /** Tiles per row (default 4). */
  columns?: number;
  /** Space between tiles, both ways (default 10). */
  gap?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface Shared {
  slots: SharedValue<Slots>;
  /** The slots when the drag began. */
  base: SharedValue<Slots>;
  /** The key of the tile being held, or '' */
  active: SharedValue<string>;
  /** 0 to 1: how far the other tiles are dimmed. */
  reordering: SharedValue<number>;
  geometry: SharedValue<GridGeometry>;
  count: SharedValue<number>;
}

interface CellProps {
  item: QuickActionItem;
  shared: Shared;
  geometry: GridGeometry;
  /** The tile's place in the current order, for its accessibility actions. */
  position: number;
  total: number;
  reorderable: boolean;
  reduceMotion: boolean;
  onPress?: (id: string) => void;
  onMeasured: (id: string, height: number) => void;
  onLift: () => void;
  onSwap: () => void;
  onDrop: (slots: Slots) => void;
  onMove: (id: string, delta: number) => void;
}

const neighbour = { duration: duration.flip, easing: easing.ease, reduceMotion: ReduceMotion.Never };
const settle = { duration: QUICK_ACTION_SETTLE_MS, easing: easing.springSoft, reduceMotion: ReduceMotion.Never };
const fade = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/** One tile, placed in the grid by its slot and carried by its own gesture. */
function Cell({ item, shared, geometry, position, total, reorderable, reduceMotion, onPress, onMeasured, onLift, onSwap, onDrop, onMove }: CellProps) {
  const theme = useTheme();
  const { id } = item;
  const { slots, base, active, reordering, geometry: geometryShared, count } = shared;

  const first = slotOrigin(position, geometry);
  const x = useSharedValue(first.x);
  const y = useSharedValue(first.y);
  const lift = useSharedValue(0);
  // True while this tile is lifted by its own gesture. A second finger on another tile cannot take the grid's `active`
  // from it, and whatever lifted a tile always puts that same tile down.
  const held = useSharedValue(false);

  // A tile whose slot changes glides to the new slot; a tile that is being held is placed by the finger instead.
  useAnimatedReaction(
    () => slots.value[id],
    (slot, previous) => {
      if (slot === undefined || slot === previous || active.value === id) return;
      const origin = slotOrigin(slot, geometryShared.value);
      if (reduceMotion || previous === null || previous === undefined) {
        x.set(origin.x);
        y.set(origin.y);
      } else {
        x.set(withTiming(origin.x, neighbour));
        y.set(withTiming(origin.y, neighbour));
      }
    },
  );
  // A change of the grid's size moves every tile at once, without a glide.
  useAnimatedReaction(
    () => geometryShared.value,
    (current) => {
      if (active.value === id) return;
      const origin = slotOrigin(slots.value[id] ?? 0, current);
      x.set(origin.x);
      y.set(origin.y);
    },
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId(`quick-action-pan-${id}`)
        .enabled(reorderable)
        .activateAfterLongPress(QUICK_ACTION_LIFT_MS)
        .onStart(() => {
          // One tile at a time: a long press on another tile while one is held does nothing.
          if (active.value !== '' && active.value !== id) return;
          held.set(true);
          active.set(id);
          base.set(slots.value);
          lift.set(withTiming(1, fade));
          reordering.set(withTiming(1, fade));
          scheduleOnRN(onLift);
        })
        .onUpdate((event) => {
          if (!held.value || active.value !== id) return;
          const g = geometryShared.value;
          const origin = slotOrigin(base.value[id] ?? 0, g);
          const rows = Math.ceil(count.value / g.columns);
          x.set(origin.x + event.translationX);
          y.set(origin.y + event.translationY * (rows > 1 ? 1 : ROW_DAMPING));
          const to = nearestSlot(x.value + g.cellWidth / 2, y.value + g.cellHeight / 2, count.value, g);
          if (to !== slots.value[id]) {
            slots.set(moveSlots(base.value, id, to));
            scheduleOnRN(onSwap);
          }
        })
        .onFinalize((_event, success) => {
          if (!held.value) return;
          held.set(false);
          // Only the drag that holds the grid's `active` changes the order and tells the screen; a tile that lifted
          // always goes back down to its slot.
          const owner = active.value === id;
          let final = slots.value;
          if (owner) {
            active.set('');
            // A gesture the system cancelled (a call, another view taking the touch) puts the tile back where it began.
            final = success ? slots.value : base.value;
            slots.set(final);
          }
          const origin = slotOrigin(final[id] ?? 0, geometryShared.value);
          x.set(reduceMotion ? origin.x : withTiming(origin.x, settle));
          y.set(reduceMotion ? origin.y : withTiming(origin.y, settle));
          lift.set(withTiming(0, reduceMotion ? fade : settle));
          if (owner) {
            reordering.set(withTiming(0, fade));
            scheduleOnRN(onDrop, final);
          }
        }),
    // The worklets read shared values and the stable callbacks below; rebuild only when one of these changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, reorderable, reduceMotion],
  );

  const darkShadow = theme.isDark ? 2 : 1;
  const style = useAnimatedStyle(() => {
    const held = lift.value;
    return {
      zIndex: held > 0 ? 3 : 0,
      opacity: active.value === id ? 1 : 1 - DIM * reordering.value,
      transform: [{ translateX: x.value }, { translateY: y.value }, { scale: reduceMotion ? 1 : 1 + (QUICK_ACTION_LIFT_SCALE - 1) * held }],
      shadowOpacity: held * LIFT_SHADOW.opacity * darkShadow,
      elevation: held * LIFT_SHADOW.elevation,
    };
  });

  const actions = [
    ...(position > 0 ? [{ name: 'moveLeft', label: 'Move left' }] : []),
    ...(position < total - 1 ? [{ name: 'moveRight', label: 'Move right' }] : []),
  ];

  const cell = (
    <Animated.View
      testID={`quick-action-cell-${id}`}
      style={[
        {
          position: 'absolute',
          left: 0,
          top: 0,
          width: geometry.cellWidth,
          minHeight: geometry.cellHeight,
          borderRadius: theme.radius.card,
          backgroundColor: theme.color.card,
          shadowColor: theme.color.lagoon,
          shadowOffset: { width: 0, height: LIFT_SHADOW.offsetY },
          shadowRadius: LIFT_SHADOW.radius,
        },
        style,
      ]}
    >
      <QuickActionTile
        testID={`quick-action-${id}`}
        icon={item.icon}
        label={item.label}
        badge={item.badge}
        disabled={item.disabled}
        accessibilityLabel={item.accessibilityLabel}
        accessibilityActions={reorderable ? actions : undefined}
        onAccessibilityAction={
          reorderable
            ? (event) => {
                const name = event.nativeEvent.actionName;
                if (name === 'moveLeft') onMove(id, -1);
                else if (name === 'moveRight') onMove(id, 1);
              }
            : undefined
        }
        onPress={onPress ? () => onPress(id) : undefined}
        onNaturalHeight={(height) => onMeasured(id, height)}
        style={{ flex: 1 }}
      />
    </Animated.View>
  );

  return reorderable ? <GestureDetector gesture={pan}>{cell}</GestureDetector> : cell;
}

/**
 * The Home screen's row of quick actions: tiles in a grid (four to a row), which people can rearrange by holding a
 * tile for 380 ms until it lifts (it scales to 1.08 and its shadow deepens, with a light haptic), dragging it over
 * the others (they slide aside in 260 ms with a selection haptic for every swap) and letting go (it settles in 300 ms).
 * `onReorder` then gets every id in the new order. For VoiceOver and TalkBack every tile has "Move left" and
 * "Move right" actions that do the same, say where the tile went, and call `onReorder` too.
 *
 * Tiles sit at fixed slots and move with transforms, so a drop never makes the layout jump. Under Reduce Motion the
 * tiles do not scale or glide: the held tile follows the finger and the others change place at once.
 */
export function QuickActionGrid({ items, onPress, onReorder, onDragChange, columns = 4, gap = 10, style, testID = 'quick-action-grid' }: QuickActionGridProps) {
  const theme = useTheme();
  const { reduceMotion } = theme;
  const { width: windowWidth } = useWindowDimensions();
  const reorderable = onReorder !== undefined && items.length > 1;

  const keys = useMemo(() => items.map((item) => item.id), [items]);
  const signature = keys.join('\u0001');
  // The order on screen: the items' own, until a tile is moved. A new order from outside replaces it.
  const [order, setOrder] = useState<string[]>(keys);
  const [seen, setSeen] = useState(signature);
  // The height each tile needs for its icon and name, by id (see the layout below).
  const [heights, setHeights] = useState<Record<string, number>>({});
  if (seen !== signature) {
    setSeen(signature);
    setOrder(keys);
    // Forget the heights of tiles that have gone.
    setHeights((current) => {
      const kept = Object.fromEntries(Object.entries(current).filter(([key]) => keys.includes(key)));
      return Object.keys(kept).length === Object.keys(current).length ? current : kept;
    });
  }

  // Layout: the width of the grid, and the height of the tallest tile (which every tile then takes). Each tile reports
  // the height its icon and name need (not the height the grid gives it), so the row also shrinks when a long name
  // goes or the text gets smaller.
  const [width, setWidth] = useState(Math.max(0, windowWidth - 2 * theme.space.gutter));
  const cellHeight = Math.max(QUICK_ACTION_MIN_HEIGHT, ...keys.map((key) => heights[key] ?? 0));
  const geometry = useMemo<GridGeometry>(
    () => ({ columns, cellWidth: cellWidthFor(width, columns, gap), cellHeight, gap }),
    [columns, width, gap, cellHeight],
  );

  const onGridLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    if (next > 0) setWidth((current) => (Math.abs(current - next) < 0.5 ? current : next));
  };
  const onMeasured = useCallback((id: string, height: number) => {
    setHeights((current) => (Math.abs((current[id] ?? 0) - height) < 0.5 ? current : { ...current, [id]: height }));
  }, []);

  const shared: Shared = {
    slots: useSharedValue<Slots>(slotsFromOrder(order)),
    base: useSharedValue<Slots>({}),
    active: useSharedValue(''),
    reordering: useSharedValue(0),
    geometry: useSharedValue<GridGeometry>(geometry),
    count: useSharedValue(items.length),
  };
  const { slots, geometry: geometryShared, count } = shared;

  // The shared values follow what React knows. (A drop leaves them already right, so this changes nothing then.)
  useEffect(() => {
    slots.set(slotsFromOrder(order));
    count.set(order.length);
  }, [order, slots, count]);
  useEffect(() => {
    geometryShared.set(geometry);
  }, [geometry, geometryShared]);

  // The gestures call these on the JS thread; they are stable and read the latest state through a ref.
  const latest = useRef({ order, items, onReorder, onDragChange });
  useEffect(() => {
    latest.current = { order, items, onReorder, onDragChange };
  });

  const commit = useCallback((next: string[]) => {
    const current = latest.current;
    if (sameOrder(current.order, next)) return;
    setOrder(next);
    current.onReorder?.(next);
  }, []);

  const onLift = useCallback(() => {
    void haptic('light');
    latest.current.onDragChange?.(true);
  }, []);
  const onSwap = useCallback(() => {
    void haptic('selection');
  }, []);
  const onDrop = useCallback(
    (final: Slots) => {
      commit(orderFromSlots(final));
      latest.current.onDragChange?.(false);
    },
    [commit],
  );
  const onMove = useCallback(
    (id: string, delta: number) => {
      const current = latest.current;
      const next = moveKeyBy(current.order, id, delta);
      if (sameOrder(current.order, next)) return;
      const item = current.items.find((candidate) => candidate.id === id);
      void haptic('selection');
      commit(next);
      AccessibilityInfo.announceForAccessibility(`${item?.label ?? 'Action'} moved to position ${next.indexOf(id) + 1} of ${next.length}`);
    },
    [commit],
  );

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  return (
    <View testID={testID} onLayout={onGridLayout} style={[{ height: gridHeight(items.length, geometry) }, style]}>
      {items.map((item) => (
        <Cell
          key={item.id}
          item={byId.get(item.id) ?? item}
          shared={shared}
          geometry={geometry}
          position={Math.max(0, order.indexOf(item.id))}
          total={order.length}
          reorderable={reorderable}
          reduceMotion={reduceMotion}
          onPress={onPress}
          onMeasured={onMeasured}
          onLift={onLift}
          onSwap={onSwap}
          onDrop={onDrop}
          onMove={onMove}
        />
      ))}
    </View>
  );
}
