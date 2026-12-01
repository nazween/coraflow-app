import React, { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/ui/theme';

import { withAlpha } from './alpha';

/** The mockup's shimmer: "animation:skel 1.2s ease-in-out infinite". */
const SHIMMER_MS = 1200;

export interface SkeletonProps {
  /** Default: the full width of the parent. */
  width?: DimensionValue;
  /** Default 14, the height of a line of text. */
  height?: number;
  /** Default 8, as the mockup's ".skel". */
  radius?: number;
  /** A round placeholder (an avatar). Its radius is half of `height`, and its width equals `height` unless given. */
  circle?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A grey placeholder the size of the thing that is loading, with a light band that sweeps across it every 1.2 s.
 * Under Reduce Motion it stays still. It is hidden from screen readers: the group that holds it (SkeletonRow, or the
 * screen) says "Loading".
 */
export function Skeleton({ width, height = 14, radius, circle = false, style, testID = 'skeleton' }: SkeletonProps) {
  const theme = useTheme();
  const { reduceMotion } = theme;
  const sweep = useSharedValue(0);
  const span = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(sweep);
      sweep.value = 0;
      return;
    }
    sweep.value = 0;
    // ReduceMotion.Never: the app's own flag decides, so Reanimated does not snap the loop to its end.
    sweep.value = withRepeat(
      withTiming(1, { duration: SHIMMER_MS, easing: Easing.inOut(Easing.ease), reduceMotion: ReduceMotion.Never }),
      -1,
      false,
      undefined,
      ReduceMotion.Never,
    );
    return () => cancelAnimation(sweep);
  }, [reduceMotion, sweep]);

  const band = useAnimatedStyle(() => ({ transform: [{ translateX: (sweep.value * 2 - 1) * span.value }] }));

  // White over the grey in light; a pale blue over the dark grey in dark, so the sweep is a highlight in both.
  const base = theme.isDark ? theme.color.lagoon : theme.color.card;
  const shimmer = withAlpha(base, theme.isDark ? 0.1 : 0.7);
  // The same colour at zero opacity, so the gradient fades through nothing instead of through grey.
  const clear = withAlpha(base, 0);

  return (
    <View
      testID={testID}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => {
        span.value = event.nativeEvent.layout.width;
      }}
      style={[
        {
          width: width ?? (circle ? height : undefined),
          alignSelf: width === undefined && !circle ? 'stretch' : undefined,
          height,
          borderRadius: circle ? height / 2 : (radius ?? 8),
          backgroundColor: theme.color.fill,
          overflow: 'hidden',
          flexShrink: 0,
        },
        style,
      ]}
    >
      {reduceMotion ? null : (
        <Animated.View testID={`${testID}-shimmer`} pointerEvents="none" style={[StyleSheet.absoluteFill, band]}>
          <LinearGradient
            colors={[clear, shimmer, clear]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
    </View>
  );
}
