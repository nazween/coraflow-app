import React, { useEffect } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, Spinner, Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import type { SaveStatus } from '../hooks';

export type { SaveStatus } from '../hooks';

/**
 * The quiet confirmation beside a switch that saves as it is flipped: a spinner while the request runs, then a tick and
 * "Saved". Idle draws nothing. The tick comes in over the soft morph duration (the mockup's tick "draws" in two steps; this
 * is one fade and a small settle), and under Reduce Motion it is simply there. A screen reader hears "Saved": on Android
 * through the polite live region, on iOS (where live regions do not exist) through an announcement when the tick appears.
 */
export function SavedTick({ status, testID = 'saved-tick' }: { status: SaveStatus; testID?: string }) {
  const { color, space, reduceMotion } = useTheme();
  const entered = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (status !== 'saved') {
      entered.value = reduceMotion ? 1 : 0;
      return;
    }
    entered.value = reduceMotion ? 1 : withTiming(1, { duration: duration.morph, easing: easing.springSoft });
  }, [status, reduceMotion, entered]);

  useEffect(() => {
    if (status === 'saved' && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility('Saved');
  }, [status]);

  const style = useAnimatedStyle(() => ({ opacity: entered.value, transform: [{ scale: 0.9 + 0.1 * entered.value }] }));

  if (status === 'idle') return null;

  if (status === 'saving') {
    return (
      <View testID={testID} accessible accessibilityLabel="Saving" accessibilityState={{ busy: true }}>
        <Spinner size={16} thickness={2} color={color.muted} />
      </View>
    );
  }
  return (
    <Animated.View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel="Saved"
      accessibilityLiveRegion="polite"
      style={[{ flexDirection: 'row', alignItems: 'center', gap: space.xs }, style]}
    >
      <Icon name="check-circle" size={16} color={color.tealInk} />
      <Text role="caption" tone="tealInk">
        Saved
      </Text>
    </Animated.View>
  );
}
