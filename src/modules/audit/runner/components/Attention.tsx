/**
 * Draws the eye to a control that stopped the person (mockup phone 7; REVIEW.md C3): the control shakes. Under Reduce Motion
 * the shake is removed, so the tap would look as if it did nothing: the control then flashes its danger colour instead.
 * The readable sentence next to it is drawn by the screen (`QuestionView`); this is only the motion.
 *
 * The animations are started through the module's own functions, as the kit's ShakeView does: a shared value is written
 * from there, never in the component's render.
 */
import React, { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';

import { useTheme } from '@/ui';

export interface AttentionProps {
  /** Goes up by one each time the eye must be drawn. Zero draws nothing. */
  pulse: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const SHAKE_STEP_MS = 36;
export const FLASH_MS = 360;
/** How strongly the danger colour shows at the start of the flash. */
const FLASH_STRENGTH = 0.3;

/** The shake: 8 pt out and back, smaller each time, over 250 ms. Never reduced: it is only played without Reduce Motion. */
function playShake(offset: SharedValue<number>): void {
  const step = { duration: SHAKE_STEP_MS, reduceMotion: ReduceMotion.Never };
  offset.value = withSequence(
    withTiming(-8, step),
    withTiming(8, step),
    withTiming(-6, step),
    withTiming(6, step),
    withTiming(-3, step),
    withTiming(3, step),
    withTiming(0, step),
  );
}

/** The flash: a light wash of the danger colour over the control, gone in 300 ms. It replaces the shake, so it is never reduced. */
function playFlash(glow: SharedValue<number>): void {
  glow.value = FLASH_STRENGTH;
  glow.value = withTiming(0, { duration: FLASH_MS, reduceMotion: ReduceMotion.Never });
}

export function Attention({ pulse, children, style, testID = 'attention' }: AttentionProps) {
  const theme = useTheme();
  const offset = useSharedValue(0);
  const glow = useSharedValue(0);
  const seen = useRef(pulse);
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));
  const wash = useAnimatedStyle(() => ({ opacity: glow.value }));

  useEffect(() => {
    if (pulse === seen.current) return;
    seen.current = pulse;
    if (theme.reduceMotion) playFlash(glow);
    else playShake(offset);
  }, [pulse, theme.reduceMotion, glow, offset]);

  return (
    <Animated.View style={[style, shake]} testID={testID}>
      {children}
      {/* Always there and transparent while nothing happens, so a flash needs no second render. It is an empty view: no
          words, no role, nothing for a screen reader to stop on. */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.wash, { backgroundColor: theme.color.danger }, wash]}
        testID={theme.reduceMotion ? `${testID}-flash` : `${testID}-shake`}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wash: { borderRadius: 22 },
});
