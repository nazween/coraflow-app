import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { IconCircle, Text, haptic, useTheme, type IconName } from '@/ui';
import { duration, easing } from '@/ui/theme';

import { moveBy, moveSlots, orderFromSlots, sameOrder, slotAt, slotsFromOrder, type Slots } from './reorderMath';

/** How long a finger rests on a row's handle before the row lifts. Short: the handle is made for dragging. */
export const REORDER_LIFT_MS = duration.fade;
/** The lifted row's scale, and how long it takes to settle into its slot when let go. */
export const REORDER_LIFT_SCALE = 1.03;
export const REORDER_SETTLE_MS = duration.morph;
/** The rows do not grow past this text size: a row has a fixed height, so a drag can work out which slot it is over. */
const MAX_FONT_SCALE = 1.6;
/**
 * From this text size up a label may take two lines (long labels such as "Pending Approval" no longer fit on one), and every row
 * gets one more line of height so a two-line label and its note still fit. All rows keep one height: the slots depend on it.
 */
export const WRAP_FONT_SCALE = 1.3;
/** What a screen reader says after a row's label: how to move it. */
export const MOVE_HINT = 'Use the actions to move this row.';
/** The lifted row's shadow and the other rows' dimming while one is held. */
const LIFT_SHADOW = { opacity: 0.2, radius: 12, offsetY: 8, elevation: 8 } as const;
const DIM = 0.2;
/** The grip: three bars. */
const GRIP_BAR = { width: 18, height: 2.5, gap: 4 } as const;

export interface ReorderItem {
  id: string;
  label: string;
  icon: IconName;
  /** A small muted line under the label. */
  note?: string;
}

export interface ReorderListProps {
  items: readonly ReorderItem[];
  /** Called with every id in its new order when a row is dropped on another place, or moved with the accessibility actions. */
  onReorder: (order: string[]) => void;
  /** Told when a row is lifted (true) and put down (false). */
  onDragChange?: (dragging: boolean) => void;
  testID?: string;
}

interface Shared {
  slots: SharedValue<Slots>;
  /** The slots when the drag began. */
  base: SharedValue<Slots>;
  /** The id of the row being held, or ''. */
  active: SharedValue<string>;
  /** 0 to 1: how far the other rows are dimmed. */
  reordering: SharedValue<number>;
  count: SharedValue<number>;
}

interface RowProps {
  item: ReorderItem;
  shared: Shared;
  position: number;
  total: number;
  /** The height of a row and the distance between the tops of two rows. */
  rowHeight: number;
  slotHeight: number;
  /** How many lines a label may take: 1, or 2 at large text sizes. */
  labelLines: number;
  reduceMotion: boolean;
  onLift: () => void;
  onSwap: () => void;
  onDrop: (slots: Slots) => void;
  onMove: (id: string, delta: number) => void;
}

const neighbour = { duration: duration.flip, easing: easing.ease, reduceMotion: ReduceMotion.Never };
const settle = { duration: REORDER_SETTLE_MS, easing: easing.springSoft, reduceMotion: ReduceMotion.Never };
const fade = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/** Three short bars: the grip of a row. Decorative (the row's actions are what a screen reader uses). */
function Grip() {
  const { color } = useTheme();
  return (
    <View style={{ gap: GRIP_BAR.gap }} importantForAccessibility="no" accessibilityElementsHidden>
      {[0, 1, 2].map((bar) => (
        <View key={bar} style={{ width: GRIP_BAR.width, height: GRIP_BAR.height, borderRadius: GRIP_BAR.height / 2, backgroundColor: color.muted }} />
      ))}
    </View>
  );
}

/** One row, placed by its slot and lifted by a drag on its handle. */
function ReorderRow({ item, shared, position, total, rowHeight, slotHeight, labelLines, reduceMotion, onLift, onSwap, onDrop, onMove }: RowProps) {
  const theme = useTheme();
  const { id } = item;
  const { slots, base, active, reordering, count } = shared;

  const y = useSharedValue(position * slotHeight);
  const lift = useSharedValue(0);
  // True while this row is lifted by its own gesture: whatever lifted a row always puts that same row down.
  const held = useSharedValue(false);

  // A row whose slot changes glides to it; the row that is being held is placed by the finger instead.
  useAnimatedReaction(
    () => slots.value[id],
    (slot, previous) => {
      if (slot === undefined || slot === previous || active.value === id) return;
      const target = slot * slotHeight;
      if (reduceMotion || previous === null || previous === undefined) y.set(target);
      else y.set(withTiming(target, neighbour));
    },
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId(`home-edit-pan-${id}`)
        .activateAfterLongPress(REORDER_LIFT_MS)
        .onStart(() => {
          // One row at a time.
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
          const origin = (base.value[id] ?? 0) * slotHeight;
          const top = Math.max(0, Math.min((count.value - 1) * slotHeight, origin + event.translationY));
          y.set(top);
          const to = slotAt(top, slotHeight, count.value);
          if (to !== slots.value[id]) {
            slots.set(moveSlots(base.value, id, to));
            scheduleOnRN(onSwap);
          }
        })
        .onFinalize((_event, success) => {
          if (!held.value) return;
          held.set(false);
          const owner = active.value === id;
          let final = slots.value;
          if (owner) {
            active.set('');
            // A gesture the system cancelled puts the row back where it began.
            final = success ? slots.value : base.value;
            slots.set(final);
          }
          const target = (final[id] ?? 0) * slotHeight;
          y.set(reduceMotion ? target : withTiming(target, settle));
          lift.set(withTiming(0, reduceMotion ? fade : settle));
          if (owner) {
            reordering.set(withTiming(0, fade));
            scheduleOnRN(onDrop, final);
          }
        }),
    // The worklets read shared values and the stable callbacks below; rebuild only when one of these changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, slotHeight, reduceMotion],
  );

  const darkShadow = theme.isDark ? 2 : 1;
  const animated = useAnimatedStyle(() => ({
    zIndex: lift.value > 0 ? 3 : 0,
    opacity: active.value === id ? 1 : 1 - DIM * reordering.value,
    transform: [{ translateY: y.value }, { scale: reduceMotion ? 1 : 1 + (REORDER_LIFT_SCALE - 1) * lift.value }],
    shadowOpacity: lift.value * LIFT_SHADOW.opacity * darkShadow,
    elevation: lift.value * LIFT_SHADOW.elevation,
  }));

  const actions = [
    ...(position > 0 ? [{ name: 'moveUp', label: 'Move up' }] : []),
    ...(position < total - 1 ? [{ name: 'moveDown', label: 'Move down' }] : []),
  ];

  return (
    <Animated.View
      testID={`home-edit-row-${id}`}
      accessible
      accessibilityLabel={`${item.label}, ${position + 1} of ${total}${item.note ? `, ${item.note}` : ''}`}
      accessibilityHint={MOVE_HINT}
      accessibilityActions={actions}
      onAccessibilityAction={(event) => {
        const name = event.nativeEvent.actionName;
        if (name === 'moveUp') onMove(id, -1);
        else if (name === 'moveDown') onMove(id, 1);
      }}
      style={[
        {
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: rowHeight,
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: theme.space.lg,
          gap: theme.space.md,
          borderRadius: theme.radius.card,
          backgroundColor: theme.color.card,
          shadowColor: theme.color.lagoon,
          shadowOffset: { width: 0, height: LIFT_SHADOW.offsetY },
          shadowRadius: LIFT_SHADOW.radius,
        },
        animated,
      ]}
    >
      <IconCircle icon={item.icon} />
      <View style={{ flex: 1 }}>
        <Text role="body" numberOfLines={labelLines} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {item.label}
        </Text>
        {item.note ? (
          <Text role="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {item.note}
          </Text>
        ) : null}
      </View>
      <GestureDetector gesture={pan}>
        <View
          testID={`home-edit-handle-${id}`}
          collapsable={false}
          style={{ width: theme.space.hit + theme.space.sm, height: rowHeight, alignItems: 'center', justifyContent: 'center' }}
        >
          <Grip />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * A list of rows that can be put in another order, for the Edit sheet of the quick actions. Hold a row's grip, drag it over the
 * others (they slide aside, with a selection haptic for each swap) and let go; `onReorder` then gets every id in the new order.
 * For VoiceOver and TalkBack every row has "Move up" and "Move down" actions that do the same, say where the row went, and call
 * `onReorder` too. The list shows the new order at once; a new order from outside (the items' own, after a refusal) replaces it
 * and the rows glide to it.
 *
 * Rows sit at fixed slots and move with transforms, so a drop never makes the layout jump. Under Reduce Motion the rows do not
 * scale or glide: the held row follows the finger and the others change place at once.
 */
export function ReorderList({ items, onReorder, onDragChange, testID = 'home-edit-list' }: ReorderListProps) {
  const theme = useTheme();
  const { reduceMotion } = theme;
  const { fontScale } = useWindowDimensions();

  const scale = Math.min(MAX_FONT_SCALE, Math.max(1, fontScale));
  const labelLines = fontScale > WRAP_FONT_SCALE ? 2 : 1;
  const rowHeight = Math.round((theme.space.rowMinHeight + (labelLines - 1) * theme.type.body.lineHeight) * scale);
  const slotHeight = rowHeight + theme.space.xs;

  const ids = useMemo(() => items.map((item) => item.id), [items]);
  const signature = ids.join('\u0001');
  // The order on screen: the items' own, until a row is moved. A new order from outside replaces it.
  const [order, setOrder] = useState<string[]>(ids);
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {
    setSeen(signature);
    setOrder(ids);
  }

  const shared: Shared = {
    slots: useSharedValue<Slots>(slotsFromOrder(order)),
    base: useSharedValue<Slots>({}),
    active: useSharedValue(''),
    reordering: useSharedValue(0),
    count: useSharedValue(items.length),
  };
  const { slots, count } = shared;

  // The shared values follow what React knows. (A drop leaves them already right, so this changes nothing then.)
  useEffect(() => {
    slots.set(slotsFromOrder(order));
    count.set(order.length);
  }, [order, slots, count]);

  // The gestures call these on the JS thread; they are stable and read the latest state through a ref.
  const latest = useRef({ order, items, onReorder, onDragChange });
  useEffect(() => {
    latest.current = { order, items, onReorder, onDragChange };
  });

  const commit = useCallback((next: string[]) => {
    const current = latest.current;
    if (sameOrder(current.order, next)) return;
    setOrder(next);
    current.onReorder(next);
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
      const next = moveBy(current.order, id, delta);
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
    <View testID={testID} style={{ height: items.length * slotHeight }}>
      {items.map((item) => (
        <ReorderRow
          key={item.id}
          item={byId.get(item.id) ?? item}
          shared={shared}
          position={Math.max(0, order.indexOf(item.id))}
          total={order.length}
          rowHeight={rowHeight}
          slotHeight={slotHeight}
          labelLines={labelLines}
          reduceMotion={reduceMotion}
          onLift={onLift}
          onSwap={onSwap}
          onDrop={onDrop}
          onMove={onMove}
        />
      ))}
    </View>
  );
}
