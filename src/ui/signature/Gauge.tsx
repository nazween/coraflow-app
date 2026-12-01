import React, { useEffect, useRef } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { duration, easing, useTheme } from '@/ui/theme';

/** The track is 12 pt high (the mockup's ".gauge"), the tick 18 pt, so it sticks out 3 pt above and below. */
export const GAUGE_TRACK_HEIGHT = 12;
export const GAUGE_TICK_HEIGHT = 18;
/** The tick sits at 80 % of the limit, where the gauge turns from teal to coral. */
export const GAUGE_WARN_AT = 0.8;

export type GaugeTone = 'ok' | 'warn' | 'over';

/** teal below 80 % of the limit, coral from 80 %, red from 100 %. */
export function gaugeTone(ratio: number): GaugeTone {
  if (ratio >= 1) return 'over';
  return ratio >= GAUGE_WARN_AT ? 'warn' : 'ok';
}

export interface GaugeProps {
  /** How much has been used. */
  value: number;
  /** The limit it is measured against (default 1, so `value` is already a fraction). A limit of 0 or less reads as 0 %. */
  max?: number;
  /**
   * What a screen reader says. It must carry the value: "51 percent of your 60 dollar limit used". Default: the
   * percentage, with "near the limit" from 80 % and "over the limit" from 100 %, because colour alone says nothing.
   */
  accessibilityLabel?: string;
  /** Grow from empty on the first render (default), over the 500 ms of the amount's count-up. */
  arrive?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** `value` over `max` as a ratio: 0 when either is not a usable number. May be more than 1. */
export function gaugeRatio(value: number, max = 1): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0 || value <= 0) return 0;
  return value / max;
}

const TONE_WORDS: Record<GaugeTone, string> = { ok: '', warn: ', near the limit', over: ', over the limit' };

/**
 * A horizontal bar that shows how much of a limit is used. The fill is the teal ink up to 80 %, the coral ink from
 * there and the danger red from 100 %, with a tick at 80 % so the line is visible before it is crossed. The fill
 * stops at the end of the track however far over the limit the value is; the label says the real percentage. It
 * grows in 340 ms when the value changes, and in 500 ms the first time it is drawn, together with the amount's
 * count-up; under Reduce Motion it jumps.
 *
 * It is one image for a screen reader whose label carries the value and, from 80 %, the words "near the limit" or
 * "over the limit". Show the amounts next to it as text too: the bar is the picture, not the only source.
 */
export function Gauge({ value, max = 1, accessibilityLabel, arrive = true, style, testID = 'gauge' }: GaugeProps) {
  const theme = useTheme();
  const { reduceMotion, color } = theme;
  const ratio = gaugeRatio(value, max);
  const tone = gaugeTone(ratio);
  const percent = Math.round(ratio * 100);
  const fraction = clamp01(ratio);

  const width = useSharedValue(arrive && !reduceMotion ? 0 : fraction);
  const arrived = useRef(false);

  useEffect(() => {
    if (reduceMotion) {
      width.value = fraction;
    } else {
      // The first fill is the long one; later changes are the standard 340 ms.
      const long = !arrived.current && arrive;
      width.value = withTiming(fraction, {
        duration: long ? duration.countUp : duration.standard,
        easing: easing.ease,
        reduceMotion: ReduceMotion.Never,
      });
    }
    arrived.current = true;
  }, [fraction, reduceMotion, arrive, width]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${width.value * 100}%` }));

  const ink = tone === 'over' ? color.danger : tone === 'warn' ? color.coralInk : color.tealInk;
  const label = accessibilityLabel ?? `${percent} percent used${TONE_WORDS[tone]}`;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[{ height: GAUGE_TRACK_HEIGHT }, style]}
    >
      <View
        testID={`${testID}-track`}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: GAUGE_TRACK_HEIGHT / 2, backgroundColor: color.fill2, overflow: 'hidden' }}
      >
        <Animated.View
          testID={`${testID}-fill`}
          style={[{ height: '100%', borderRadius: GAUGE_TRACK_HEIGHT / 2, backgroundColor: ink }, fillStyle]}
        />
      </View>
      <View
        testID={`${testID}-tick`}
        style={{
          position: 'absolute',
          top: -(GAUGE_TICK_HEIGHT - GAUGE_TRACK_HEIGHT) / 2,
          left: `${GAUGE_WARN_AT * 100}%`,
          width: 2,
          height: GAUGE_TICK_HEIGHT,
          marginLeft: -1,
          borderRadius: 1,
          backgroundColor: color.lineStrong,
        }}
      />
    </View>
  );
}
