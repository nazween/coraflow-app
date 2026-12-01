import React, { useEffect } from 'react';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

/** The mockup's ".rise": a section moves up 14 pt as it fades in, and each section starts 45 ms after the one above it. */
export const RISE_DISTANCE = 14;
export const RISE_STEP_MS = 45;

const rising = { duration: duration.standard, easing: easing.ease, reduceMotion: ReduceMotion.Never };

export interface RiseProps {
  /** The section's place on the screen: it starts `index` steps (45 ms each) after the room appears. */
  index: number;
  children: React.ReactNode;
  testID?: string;
}

/**
 * One block of the room arriving (ADDITIONS.md 2.5, the `ready` state): opacity 0 to 1 and 14 pt up, in 340 ms with the theme's
 * ease, 45 ms after the block above it. Under Reduce Motion the fade stays and nothing travels or waits. It plays once, when the
 * block first appears (when the room has loaded, or at once from the copy saved on the phone), never again when the room changes.
 *
 * The Home and Profile screens each have their own copy of the mockup's ".rise"; the shared kit has none.
 */
export function Rise({ index, children, testID }: RiseProps) {
  const { reduceMotion } = useTheme();
  const progress = useSharedValue(0);

  useEffect(() => {
    const wait = reduceMotion ? 0 : Math.max(0, index) * RISE_STEP_MS;
    progress.value = wait > 0 ? withDelay(wait, withTiming(1, rising)) : withTiming(1, rising);
  }, [index, progress, reduceMotion]);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: reduceMotion ? 0 : (1 - progress.value) * RISE_DISTANCE }],
  }));

  return (
    <Animated.View testID={testID} style={animated}>
      {children}
    </Animated.View>
  );
}
