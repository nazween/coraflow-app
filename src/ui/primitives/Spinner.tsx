import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/ui/theme';

/** One turn in 700 ms, as the mockup's ".spin{animation:spin .7s linear infinite}". */
const TURN_MS = 700;

export interface SpinnerProps {
  /** Side in points. The mockup's spinner is 20; inside a small button it is 16. */
  size?: number;
  /** Ring thickness in points. The mockup's is 2.5, and 2 for the 16 pt one. */
  thickness?: number;
  /** Default: the theme's text colour. */
  color?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A ring with a quarter missing that turns once every 700 ms. It keeps turning under Reduce Motion (the app's
 * theme flag and Reanimated's own system flag alike): a spinner is the one motion that says "wait", so the setting
 * does not stop it. It is hidden from screen readers; the control
 * that shows it says it is busy.
 */
export function Spinner({ size = 20, thickness = 2.5, color, style, testID = 'spinner' }: SpinnerProps) {
  const theme = useTheme();
  const turn = useSharedValue(0);

  useEffect(() => {
    turn.value = 0;
    // ReduceMotion.Never on both: Reanimated's default (System) would jump to the end and stop the repeat when the
    // phone's Reduce Motion is on, which would freeze the ring.
    turn.value = withRepeat(
      withTiming(360, { duration: TURN_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never }),
      -1,
      false,
      undefined,
      ReduceMotion.Never,
    );
    return () => cancelAnimation(turn);
  }, [turn]);

  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));

  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const centre = size / 2;

  return (
    <Animated.View
      testID={testID}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: size, height: size }, animatedStyle, style]}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Three quarters of the ring, with the gap centred on the right like the mockup's transparent right border. */}
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={color ?? theme.color.text}
          strokeWidth={thickness}
          strokeDasharray={[circumference * 0.75, circumference * 0.25]}
          rotation={45}
          origin={`${centre}, ${centre}`}
        />
      </Svg>
    </Animated.View>
  );
}
