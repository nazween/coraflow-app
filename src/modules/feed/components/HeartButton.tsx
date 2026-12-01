import React from 'react';
import { View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, PressableScale, Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import { heartsText } from '../items';

/** The heart pops from this size back to 1, on the theme's springy curve. */
const POP_FROM = 0.7;

export interface HeartButtonProps {
  count: number;
  reacted: boolean;
  /** A tap: the caller sends the opposite of `reacted`. */
  onToggle: () => void;
  /** Makes the count a button of its own (who gave a heart). */
  onShowReactors?: () => void;
  testID?: string;
}

/**
 * The heart of a card (FEED-06): one 44 pt button and the count beside it. A tap plays a light haptic and, when the heart is
 * given, a spring pop (a fade-free pop under Reduce Motion: nothing moves). The heart is the one accent of the Feed: filled in
 * coral ink when it is given, an outline in lagoon when it is not; the state is also in the icon's shape, never in colour alone.
 * A screen reader hears a toggle button called "Heart" with the number as its value.
 */
export function HeartButton({ count, reacted, onToggle, onShowReactors, testID = 'heart' }: HeartButtonProps) {
  const { color, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const press = () => {
    if (!reacted && !reduceMotion) {
      scale.set(POP_FROM);
      scale.set(withTiming(1, { duration: duration.morph, easing: easing.spring, reduceMotion: ReduceMotion.Never }));
    }
    onToggle();
  };

  const countText = count > 0 ? String(count) : null;
  return (
    <View testID={`${testID}-row`} style={{ flexDirection: 'row', alignItems: 'center' }}>
      <PressableScale
        testID={testID}
        accessibilityRole="togglebutton"
        accessibilityLabel="Heart"
        accessibilityValue={{ text: heartsText(count) }}
        accessibilityState={{ checked: reacted }}
        haptic="light"
        onPress={press}
        style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <Animated.View style={popStyle}>
          <Icon name={reacted ? 'heart-f' : 'heart'} size={24} color={reacted ? color.coralInk : color.lagoon} />
        </Animated.View>
      </PressableScale>
      {countText === null ? null : onShowReactors ? (
        <PressableScale
          testID={`${testID}-count`}
          accessibilityLabel={`${heartsText(count)}, see who`}
          onPress={onShowReactors}
          style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 6, justifyContent: 'center' }}
        >
          <Text role="subhead" tone="lagoon" tabular>
            {countText}
          </Text>
        </PressableScale>
      ) : (
        <Text role="subhead" tone="lagoon" tabular testID={`${testID}-count`} accessibilityElementsHidden importantForAccessibility="no">
          {countText}
        </Text>
      )}
    </View>
  );
}
