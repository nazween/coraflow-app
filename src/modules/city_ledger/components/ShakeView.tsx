import React, { useEffect, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';

import { duration, easing } from '@/ui/theme';
import { useTheme } from '@/ui';

/** The mockup's ".shake" keyframes: the offset reached at 15, 30, 45, 60, 75 and 100 % of 360 ms. */
export const SHAKE_OFFSETS = [-10, 9, -7, 5, -3, 0] as const;
const STEP_MS = [54, 54, 54, 54, 54, 90] as const;

/** Runs the keyframes on a shared value: 360 ms in six steps that ease out and settle back at 0. */
function playShake(x: SharedValue<number>): void {
  x.value = withSequence(
    ...SHAKE_OFFSETS.map((offset, i) =>
      withTiming(offset, { duration: Math.min(STEP_MS[i], duration.sheet), easing: easing.shake, reduceMotion: ReduceMotion.Never }),
    ),
  );
}

export interface ShakeViewProps {
  /**
   * Counts the failed attempts: each time it goes up the row shakes once (the screen plays the error haptic itself). Starts at 0
   * and does nothing on the first render. Under Reduce Motion nothing travels: the field's own error text carries the message.
   */
  token: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  testID?: string;
}

/** A row that shakes sideways, 360 ms, when `token` goes up: the mockup's answer to a save with something missing. */
export function ShakeView({ token, style, children, testID }: ShakeViewProps) {
  const { reduceMotion } = useTheme();
  const x = useSharedValue(0);
  const last = useRef(token);
  const animated = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  useEffect(() => {
    if (token === last.current) return;
    last.current = token;
    if (reduceMotion) return;
    playShake(x);
  }, [token, reduceMotion, x]);

  return (
    <Animated.View testID={testID} style={[style, animated]}>
      {children}
    </Animated.View>
  );
}
