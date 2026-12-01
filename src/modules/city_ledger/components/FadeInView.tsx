import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, type SharedValue } from 'react-native-reanimated';

import { useTheme } from '@/ui';

import { PANE_FADE_MS, fadeFullyIn } from '../motion';

export interface FadeInViewProps {
  /** How long the view stays invisible before its fade starts. Default: none. Under Reduce Motion there is never a wait. */
  delayMs?: number;
  /** How long the fade is. Default: 220 ms. */
  durationMs?: number;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'none' | 'auto';
  testID?: string;
  children?: React.ReactNode;
}

/** Starts the fade on a shared value that is at 0: after `wait` milliseconds, to fully visible in `ms`. */
function startFade(appear: SharedValue<number>, wait: number, ms: number): void {
  appear.value = wait > 0 ? withDelay(wait, fadeFullyIn(ms)) : fadeFullyIn(ms);
}

/**
 * A view that fades in when it mounts (ADDITIONS.md 6.5): a pane after the Mine / All staff switch, or the limit banner once the
 * gauge has arrived. Reduce Motion keeps the fade and drops the wait.
 *
 * It is a shared value rather than an `entering` animation, so a view that also carries an animated style can sit inside it without
 * the two writing the same property.
 */
export function FadeInView({ delayMs = 0, durationMs = PANE_FADE_MS, style, pointerEvents, testID, children }: FadeInViewProps) {
  const { reduceMotion } = useTheme();
  const appear = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({ opacity: appear.value }));

  useEffect(() => {
    startFade(appear, reduceMotion ? 0 : delayMs, durationMs);
  }, [appear, delayMs, durationMs, reduceMotion]);

  return (
    <Animated.View testID={testID} pointerEvents={pointerEvents} style={[style, animated]}>
      {children}
    </Animated.View>
  );
}
