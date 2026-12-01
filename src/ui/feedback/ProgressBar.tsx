import React, { useEffect } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { duration, easing, useTheme } from '@/ui/theme';

export interface ProgressBarProps {
  /** How far along, from 0 to 1. Anything outside is held to the ends. */
  value: number;
  /** What a screen reader says ("Rooms cleaned"). The percentage is added by the progress bar role. */
  accessibilityLabel?: string;
  /** Words for the value instead of a percentage ("12 of 20 rooms"). */
  valueText?: string;
  /** Track height in points. The mockup's ".bar" is 8; the widgets use 6. */
  height?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/**
 * A horizontal bar with a teal fill on a grey track (the mockup's ".bar"). The fill grows in 340 ms on the ease curve,
 * and jumps to the new value under Reduce Motion. A progress bar role carries the percentage for screen readers; show
 * the number next to it too, because the teal fill is not enough on its own.
 */
export function ProgressBar({ value, accessibilityLabel, valueText, height = 8, style, testID = 'progress-bar' }: ProgressBarProps) {
  const theme = useTheme();
  const fraction = clamp01(value);
  const fill = useSharedValue(fraction);

  useEffect(() => {
    if (theme.reduceMotion) {
      fill.value = fraction;
      return;
    }
    fill.value = withTiming(fraction, { duration: duration.standard, easing: easing.ease, reduceMotion: ReduceMotion.Never });
  }, [fraction, theme.reduceMotion, fill]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100), text: valueText }}
      style={[
        { height, borderRadius: height / 2, backgroundColor: theme.color.fill2, overflow: 'hidden' },
        style,
      ]}
    >
      <Animated.View
        testID={`${testID}-fill`}
        style={[{ height: '100%', borderRadius: height / 2, backgroundColor: theme.color.teal }, fillStyle]}
      />
    </View>
  );
}
