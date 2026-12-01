import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/ui';
import { easing } from '@/ui/theme';

import { slotsLabel } from '../format';

/** The mockup's ".pips i": 36 x 8, radius 4, 4 pt apart; a pip empties in 250 ms. */
const PIP_WIDTH = 36;
const PIP_WIDTH_MANY = 28;
const PIP_HEIGHT = 8;
const PIP_GAP = 4;
const PIP_MS = 250;
/** Up to this many slots the pips are 36 pt wide; more of them are narrower so that five still fit beside the words. */
const FULL_WIDTH_SLOTS = 3;

const timing = { duration: PIP_MS, easing: easing.ease, reduceMotion: ReduceMotion.Never };

function Pip({ filled, width }: { filled: boolean; width: number }) {
  const { color } = useTheme();
  const fill = useSharedValue(filled ? 1 : 0);

  useEffect(() => {
    // A fade, so it keeps playing under Reduce Motion (nothing travels).
    fill.value = withTiming(filled ? 1 : 0, timing);
  }, [filled, fill]);

  const filledStyle = useAnimatedStyle(() => ({ opacity: fill.value }));

  return (
    <View testID={filled ? 'wifi-pip-on' : 'wifi-pip-off'} style={{ width, height: PIP_HEIGHT }}>
      {/* A free slot is an outline and a used one is a fill, so they differ by more than colour. */}
      <View
        style={{
          ...StyleSheet.absoluteFill,
          borderRadius: PIP_HEIGHT / 2,
          backgroundColor: color.card,
          borderWidth: 1.5,
          borderColor: color.lineStrong,
        }}
      />
      <Animated.View
        style={[{ ...StyleSheet.absoluteFill, borderRadius: PIP_HEIGHT / 2, backgroundColor: color.tealInk }, filledStyle]}
      />
    </View>
  );
}

export interface DevicePipsProps {
  /** Devices signed in on the code. */
  used: number;
  /** The slots the code has: one pip each. */
  limit: number;
}

/**
 * A discrete capacity indicator: one separate segment for each slot of the code, filled for each device in use
 * (HIG "Gauges": the number of segments matches the capacity). One image for a screen reader: "2 of 2 device slots in use".
 * A pip empties over 250 ms when a device leaves.
 */
export function DevicePips({ used, limit }: DevicePipsProps) {
  const slots = Math.max(0, Math.floor(limit));
  const inUse = Math.min(Math.max(0, Math.floor(used)), slots);
  const width = slots <= FULL_WIDTH_SLOTS ? PIP_WIDTH : PIP_WIDTH_MANY;

  return (
    <View
      testID="wifi-pips"
      accessible
      accessibilityRole="image"
      accessibilityLabel={slotsLabel(inUse, slots)}
      style={{ flexDirection: 'row', gap: PIP_GAP, flexShrink: 0 }}
    >
      {Array.from({ length: slots }, (_, index) => (
        <Pip key={index} filled={index < inUse} width={width} />
      ))}
    </View>
  );
}
