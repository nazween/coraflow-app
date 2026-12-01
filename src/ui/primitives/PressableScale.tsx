import React, { forwardRef, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PressableProps,
  type PressableStateCallbackType,
  type StyleProp,
  type View,
  type ViewStyle,
} from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { duration, easing, haptic as playHaptic, space, useTheme, type HapticKind } from '@/ui/theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** The mockup's press scale (".btn:active{transform:scale(.97)}"). */
export const PRESS_SCALE = 0.97;

/** Under Reduce Motion the press fades instead of scaling: this is how far. */
const REDUCED_MOTION_PRESS_OPACITY = 0.7;

type PressableStyle = StyleProp<ViewStyle> | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);
type TransformList = Exclude<ViewStyle['transform'], string | undefined>;

/**
 * The press animation. ReduceMotion.Never because the component handles Reduce Motion itself (no scale, a fade):
 * Reanimated's default would snap the fade instead of running it.
 */
const pressTiming = { duration: duration.press, easing: easing.ease, reduceMotion: ReduceMotion.Never };


export interface PressableScaleProps extends Omit<PressableProps, 'style' | 'children'> {
  /**
   * A style, or a function of the press state. Its opacity and transform are kept: the press fade multiplies the
   * opacity, and the press scale is added after the transform. Give the transform as an array; the string form
   * ("rotate(45deg)") is not supported here.
   */
  style?: PressableStyle;
  children?: React.ReactNode | ((state: PressableStateCallbackType) => React.ReactNode);
  /** How far the view scales while pressed (default 0.97). Use 1 for no scale, for a row that changes colour instead. */
  scaleTo?: number;
  /**
   * The opacity while pressed. Default: no fade in normal motion, 0.7 under Reduce Motion, where the fade replaces the
   * scale. Give a value (the link's 0.55) to fade in both.
   */
  pressedOpacity?: number;
  /** A haptic played when the press completes, before onPress. None by default. */
  haptic?: HapticKind;
  /**
   * The control looks and is announced as enabled but ignores presses and shows no press feedback: onPress,
   * onLongPress, onPressIn and onPressOut are not called, and a style or children function always sees
   * pressed = false. For a busy button: a disabled one would be read out as "dimmed".
   */
  inert?: boolean;
}

/**
 * A pressable that shrinks to 0.97 in 140 ms while the finger is down (Reanimated, the theme's ease), with an optional
 * haptic and a hit area of at least 44 x 44 pt. Under Reduce Motion nothing moves: it fades instead.
 *
 * It is a button by default (accessibilityRole "button"). A control with no text of its own needs an
 * accessibilityLabel. The 44 pt hit area is a hitSlop worked out from the measured size, so a 30 pt icon keeps its
 * look; the parent must leave room for it, because a touch outside the parent's bounds never reaches a child on Android.
 */
export const PressableScale = forwardRef<View, PressableScaleProps>(function PressableScale(
  {
    style,
    children,
    scaleTo = PRESS_SCALE,
    pressedOpacity,
    haptic,
    inert = false,
    disabled,
    hitSlop,
    accessibilityRole = 'button',
    accessibilityState,
    onPress,
    onPressIn,
    onPressOut,
    onLongPress,
    onLayout,
    ...rest
  },
  ref,
) {
  const theme = useTheme();
  const { reduceMotion } = theme;
  const progress = useSharedValue(0);
  const [slop, setSlop] = useState<PressableProps['hitSlop']>(undefined);
  const [pressed, setPressed] = useState(false);

  const idle = disabled === true || inert;
  const fadeTo = pressedOpacity ?? (reduceMotion ? REDUCED_MOTION_PRESS_OPACITY : 1);
  const travelTo = reduceMotion ? 1 : scaleTo;
  // The press state is only kept in React state when a style or children function asks for it.
  const tracksState = typeof style === 'function' || typeof children === 'function';

  useEffect(() => {
    // A control that becomes disabled or busy while a finger is on it gets no pressOut: put it back by hand.
    if (idle) {
      if (progress.value !== 0) progress.value = withTiming(0, pressTiming);
      setPressed(false);
    }
  }, [idle, progress]);

  const state: PressableStateCallbackType = { pressed, hovered: false };
  // The caller's opacity and transform are taken out of the style and composed with the press animation below,
  // because the animated style comes last and would otherwise replace them.
  const { opacity: ownOpacity, transform: ownTransform, ...ownStyle } = (StyleSheet.flatten(
    typeof style === 'function' ? style(state) : style,
  ) ?? {}) as ViewStyle;
  const baseOpacity = typeof ownOpacity === 'number' ? ownOpacity : 1;
  // Keyed by content, so a new array with the same transform does not rebuild the animated style on every render.
  const transformKey = JSON.stringify(Array.isArray(ownTransform) ? ownTransform : []);
  const baseTransform = useMemo(() => JSON.parse(transformKey) as TransformList, [transformKey]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: baseOpacity * (1 - progress.value * (1 - fadeTo)),
    transform: [...baseTransform, { scale: 1 - progress.value * (1 - travelTo) }] as TransformList,
  }));

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      if (idle) return;
      progress.value = withTiming(1, pressTiming);
      if (tracksState) setPressed(true);
      onPressIn?.(event);
    },
    [idle, progress, tracksState, onPressIn],
  );

  const handlePressOut = useCallback(
    (event: GestureResponderEvent) => {
      progress.value = withTiming(0, pressTiming);
      if (tracksState) setPressed(false);
      if (!inert) onPressOut?.(event);
    },
    [inert, progress, tracksState, onPressOut],
  );

  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      if (inert) return;
      if (haptic) void playHaptic(haptic);
      onPress?.(event);
    },
    [inert, haptic, onPress],
  );

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      const x = Math.max(0, (space.hit - width) / 2);
      const y = Math.max(0, (space.hit - height) / 2);
      setSlop((current) => {
        if (x === 0 && y === 0) return current === undefined ? current : undefined;
        const next = { top: y, bottom: y, left: x, right: x };
        const same = current && typeof current === 'object' && current.top === y && current.left === x;
        return same ? current : next;
      });
      onLayout?.(event);
    },
    [onLayout],
  );

  const content = typeof children === 'function' ? children(state) : children;

  return (
    <AnimatedPressable
      ref={ref}
      accessibilityRole={accessibilityRole}
      accessibilityState={accessibilityState}
      disabled={disabled}
      hitSlop={hitSlop ?? slop}
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onLongPress={inert ? undefined : onLongPress}
      onLayout={handleLayout}
      style={[ownStyle, animatedStyle]}
      {...rest}
    >
      {content}
    </AnimatedPressable>
  );
});
