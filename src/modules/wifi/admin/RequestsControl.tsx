import React, { useEffect, useRef } from 'react';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { Segmented, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

export type ApproverPaneName = 'mine' | 'requests';

/** The mockup's ".cnt.pop": the count springs up a little and settles in 340 ms when it changes. */
export const POP_SCALE = 1.04;

export interface RequestsControlProps {
  pane: ApproverPaneName;
  onChange: (pane: ApproverPaneName) => void;
  /** How many requests wait. Shown after "Requests" when it is above 0. */
  count: number;
}

/**
 * The control under the title of the WiFi screen for the approver account: "My WiFi" and "Requests (3)". When the count changes
 * (a request is decided, or a new one comes in) the control gives one small spring, the nearest the UI kit's segmented control
 * allows to the mockup's popping count; under Reduce Motion it stays still, and the number is read out as part of the segment.
 */
export function RequestsControl({ pane, onChange, count }: RequestsControlProps) {
  const { reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const previous = useRef(count);

  useEffect(() => {
    if (previous.current === count) return;
    previous.current = count;
    if (reduceMotion) return;
    scale.set(
      withSequence(
        withTiming(POP_SCALE, { duration: duration.press, easing: easing.spring, reduceMotion: ReduceMotion.Never }),
        withTiming(1, { duration: duration.standard, easing: easing.springSoft, reduceMotion: ReduceMotion.Never }),
      ),
    );
  }, [count, reduceMotion, scale]);

  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={animated}>
      <Segmented
        testID="wifi-pane-control"
        accessibilityLabel="WiFi access view"
        value={pane}
        onChange={(value) => onChange(value === 'requests' ? 'requests' : 'mine')}
        options={[
          { value: 'mine', label: 'My WiFi' },
          {
            value: 'requests',
            label: 'Requests',
            count: count > 0 ? count : undefined,
            accessibilityLabel: count > 0 ? `Requests, ${count} waiting` : 'Requests',
          },
        ]}
      />
    </Animated.View>
  );
}
