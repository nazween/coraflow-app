import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

/** The mockup's ".rise": a section moves up 14 pt as it fades in, and each section starts 45 ms after the one before. */
export const RISE_DISTANCE = 14;
export const RISE_STEP_MS = 45;

/** Where the sections start counting: the greeting's three lines take the first three steps in the mockup. */
export const RISE_FIRST_SECTION = 3;

export interface RiseProps {
  /** The section's place in the screen: it starts `index` steps (45 ms each) after the screen appears. */
  index: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const rising = { duration: duration.standard, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/**
 * One section of the Home screen arriving: opacity 0 to 1 and 14 pt up, in 340 ms with the theme's ease, 45 ms after the
 * section above it. Under Reduce Motion nothing moves and nothing fades: the section is simply there. It plays once, when
 * the section first appears, never again when its data changes.
 */
export function Rise({ index, children, style, testID }: RiseProps) {
  const { reduceMotion } = useTheme();
  const progress = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = 1;
      return;
    }
    progress.value = withDelay(Math.max(0, index) * RISE_STEP_MS, withTiming(1, rising));
    // The entrance belongs to the first appearance only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduceMotion]);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * RISE_DISTANCE }],
  }));

  return (
    <Animated.View testID={testID} style={[animated, style]}>
      {children}
    </Animated.View>
  );
}
