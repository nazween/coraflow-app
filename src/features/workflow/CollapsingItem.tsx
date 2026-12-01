import React, { useCallback, useEffect, useRef } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

/** ".ap-li": the row's height folds in 280 ms and it fades in 200 ms ("transition:height .28s var(--ease),opacity .2s"). */
export const COLLAPSE_HEIGHT_MS = 280;
export const COLLAPSE_FADE_MS = duration.fade;

export interface CollapsingItemProps {
  /**
   * True folds the row away (its height shrinks to nothing while it fades); false opens it again, which is how Undo
   * brings a row back in place. A row that starts collapsed is closed without any movement.
   */
  collapsed: boolean;
  /**
   * The fold has finished. Remove the item from the list here (a row that leaves the list is first folded, then dropped, so
   * the rows below slide up instead of jumping).
   */
  onCollapsed?: () => void;
  /**
   * The identity of the item this wrapper shows: pass the list's key (`String(item.id)`). In a recycling list (FlashList,
   * so `CursorList`) the same wrapper is handed to another item once a row has left; when the key changes the wrapper
   * forgets the old row (its height and its folded state) and shows the new one as it is, with no animation.
   */
  itemKey?: string | number;
  children?: React.ReactNode;
  /** Placement of the wrapper. Do not give it a height. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Wraps one row of a list so that it can leave the way the mockup's ".ap-li.gone" does: the height folds over 280 ms
 * while the row fades over 200 ms, and the rows under it follow. Under Reduce Motion the row fades first and then
 * disappears, with no sliding. A collapsed row takes no touches and is hidden from screen readers.
 *
 *     <CollapsingItem itemKey={item.id} collapsed={leaving.has(item.id)} onCollapsed={() => drop(item.id)}>
 *       <PassRow pass={item} />
 *     </CollapsingItem>
 *
 * It measures its content, so the row can be any height and may change height while it is shown. Inside a recycling list
 * always pass `itemKey`.
 */
export function CollapsingItem({ collapsed, onCollapsed, itemKey, children, style, testID = 'collapsing-item' }: CollapsingItemProps) {
  const { reduceMotion } = useTheme();
  // 1 = the row's full height, 0 = folded away. `fade` is its own value because the two run for different times.
  const size = useSharedValue(collapsed ? 0 : 1);
  const fade = useSharedValue(collapsed ? 0 : 1);
  // The row's natural height; 0 until it has been measured, and the wrapper is as tall as its content until then.
  const natural = useSharedValue(0);
  // What `collapsed` was when the animation last ran: only a change plays one (not the first render, not a repeated effect).
  const played = useRef(collapsed);
  // True while the height is moving: a layout report then is not taken for the row's real height.
  const folding = useRef(false);
  // Counts the items this wrapper has shown, so that the end of an animation started for an earlier item is ignored.
  const generation = useRef(0);
  const shownKey = useRef(itemKey);
  const latest = useRef(onCollapsed);
  useEffect(() => {
    latest.current = onCollapsed;
  });
  const foldEnded = useCallback((gen: number, report: boolean) => {
    if (gen !== generation.current) return;
    folding.current = false;
    if (report) latest.current?.();
  }, []);

  // A recycled wrapper now shows another item: snap to that item's state, with no animation, and stop any fold that was
  // running for the old one (its end is then ignored). This runs before the effect below, which then sees no change to play.
  // The old row's height stays as the first guess: the content view is never squeezed by the wrapper, so its next layout
  // report is the new row's real height, and with no fold running it is taken at once. (Zeroing the height would not help:
  // a key that leaves an animated style is not reset on the native view, so the old height would stay applied anyway.)
  useEffect(() => {
    if (Object.is(shownKey.current, itemKey)) return;
    shownKey.current = itemKey;
    generation.current += 1;
    cancelAnimation(size);
    cancelAnimation(fade);
    size.set(collapsed ? 0 : 1);
    fade.set(collapsed ? 0 : 1);
    folding.current = false;
    played.current = collapsed;
  }, [itemKey, collapsed, size, fade]);

  useEffect(() => {
    if (played.current === collapsed) return;
    played.current = collapsed;
    cancelAnimation(size);
    cancelAnimation(fade);
    const gen = generation.current;
    const heightTiming = { duration: COLLAPSE_HEIGHT_MS, easing: easing.ease, reduceMotion: ReduceMotion.Never };
    const fadeTiming = { duration: COLLAPSE_FADE_MS, easing: easing.ease, reduceMotion: ReduceMotion.Never };
    if (collapsed) {
      folding.current = true;
      if (reduceMotion) {
        // No travel: fade out, then drop the height at once.
        fade.set(
          withTiming(0, fadeTiming, (done) => {
            if (done) {
              size.set(0);
              scheduleOnRN(foldEnded, gen, true);
            }
          }),
        );
      } else {
        fade.set(withTiming(0, fadeTiming));
        size.set(
          withTiming(0, heightTiming, (done) => {
            if (done) scheduleOnRN(foldEnded, gen, true);
          }),
        );
      }
    } else {
      if (reduceMotion) {
        folding.current = false;
        size.set(1);
      } else {
        folding.current = true;
        size.set(
          withTiming(1, heightTiming, (done) => {
            if (done) scheduleOnRN(foldEnded, gen, false);
          }),
        );
      }
      fade.set(withTiming(1, fadeTiming));
    }
  }, [collapsed, reduceMotion, size, fade, foldEnded]);

  const wrapper = useAnimatedStyle(() => {
    const open = size.value;
    // Until the first measurement the wrapper has no height of its own, so the row is laid out normally.
    return natural.value > 0 ? { height: natural.value * open, opacity: fade.value } : { opacity: fade.value };
  });

  const measure = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    // While the height moves, a report must not be taken for the real height; at rest (open or folded) every report is.
    if (height > 0 && (!folding.current || natural.get() === 0)) natural.set(height);
  };

  return (
    <Animated.View
      testID={testID}
      pointerEvents={collapsed ? 'none' : 'auto'}
      accessibilityElementsHidden={collapsed}
      importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
      style={[{ overflow: 'hidden' }, style, wrapper]}
    >
      <View testID={`${testID}-content`} onLayout={measure}>
        {children}
      </View>
    </Animated.View>
  );
}
