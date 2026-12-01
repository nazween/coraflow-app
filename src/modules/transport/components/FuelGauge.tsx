import React, { useEffect, useRef } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { GAUGE_TICK_HEIGHT, GAUGE_TRACK_HEIGHT, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import type { FuelReading } from '../format';

export interface FuelGaugeProps {
  reading: FuelReading;
  /** What a screen reader says. It must carry the value: "642 litres of 700 in the tank, 92 percent". */
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The fuel gauge of the boat log: the same 12 pt track, the same inks and the same motion as the design system's `Gauge`, read the
 * other way round. That gauge shows how much of a LIMIT is used (teal to 80 %, coral from there); this one shows how much fuel is
 * LEFT, so it is teal while the tank holds more than the reserve and turns to the coral ink under it, with the tick on the reserve
 * line instead of at 80 %.
 *
 * The fill is the current fuel of the tank plus its reserve capacity. The colour alone says nothing, so the label carries the value
 * and the words, and the litres are shown as text next to it (`FuelHero`).
 */
export function FuelGauge({ reading, accessibilityLabel, style, testID = 'fuel-gauge' }: FuelGaugeProps) {
  const theme = useTheme();
  const { reduceMotion, color } = theme;
  const fraction = reading.ratio;
  const ink = reading.underReserve !== null ? color.coralInk : color.tealInk;

  const width = useSharedValue(reduceMotion ? fraction : 0);
  const arrived = useRef(false);

  useEffect(() => {
    if (reduceMotion) {
      width.value = fraction;
    } else {
      // The first fill is the long one, to go with the litres counting up; later changes are the standard 340 ms.
      const long = !arrived.current;
      width.value = withTiming(fraction, { duration: long ? duration.countUp : duration.standard, easing: easing.ease, reduceMotion: ReduceMotion.Never });
    }
    arrived.current = true;
  }, [fraction, reduceMotion, width]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${width.value * 100}%` }));
  const tick = reading.reserveAt;

  return (
    <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={[{ height: GAUGE_TRACK_HEIGHT }, style]}>
      <View
        testID={`${testID}-track`}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: GAUGE_TRACK_HEIGHT / 2, backgroundColor: color.fill2, overflow: 'hidden' }}
      >
        <Animated.View
          testID={`${testID}-fill`}
          style={[{ height: '100%', borderRadius: GAUGE_TRACK_HEIGHT / 2, backgroundColor: ink }, fillStyle]}
        />
      </View>
      {tick !== null ? (
        <View
          testID={`${testID}-reserve`}
          style={{
            position: 'absolute',
            top: -(GAUGE_TICK_HEIGHT - GAUGE_TRACK_HEIGHT) / 2,
            left: `${tick * 100}%`,
            width: 2,
            height: GAUGE_TICK_HEIGHT,
            marginLeft: -1,
            borderRadius: 1,
            backgroundColor: color.lineStrong,
          }}
        />
      ) : null}
    </View>
  );
}
