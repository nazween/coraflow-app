import React from 'react';
import Animated, { FadeInDown, ReduceMotion } from 'react-native-reanimated';

import { duration, easing, useTheme } from '@/ui/theme';

/** The mockup's ".rise": each group arrives 45 ms after the one above it. */
export const RISE_STEP_MS = 45;

/**
 * One block of a screen arriving: it fades in while it rises a few points, `index` steps after the first (340 ms, the theme's
 * ease). Under Reduce Motion nothing travels and nothing is delayed: the block is simply there.
 */
export function Rise({ index = 0, children }: { index?: number; children: React.ReactNode }) {
  const { reduceMotion } = useTheme();
  if (reduceMotion) return <>{children}</>;
  return (
    <Animated.View
      entering={FadeInDown.delay(index * RISE_STEP_MS)
        .duration(duration.standard)
        .easing(easing.ease)
        .reduceMotion(ReduceMotion.Never)}
    >
      {children}
    </Animated.View>
  );
}
