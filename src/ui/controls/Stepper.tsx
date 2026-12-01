import React, { forwardRef, useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { Icon } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { duration, useTheme } from '@/ui/theme';

import { timing } from './feedback';

/** ".stepper": a fill pill with a 22 radius and 4 pt between its parts; each button is 44 x 44. */
const BUTTON = 44;
const GAP = 4;
const MIN_OUTPUT_WIDTH = 22;
/** The number pops to 1.28 and back in 340 ms (the mockup's "pop" keyframes: the peak at 40 %). */
const POP_SCALE = 1.28;
const POP_UP_MS = Math.round(duration.standard * 0.4);
const POP_DOWN_MS = duration.standard - POP_UP_MS;

export interface StepperProps {
  /** The number. Controlled: the caller keeps the value. */
  value: number;
  /** Gets the new number (never outside min and max). */
  onChange: (value: number) => void;
  /** The least number; the minus button is disabled there. Default 0. */
  min?: number;
  /** The most number; the plus button is disabled there. Default 99. */
  max?: number;
  /** How much one tap adds or takes. Default 1. */
  step?: number;
  /**
   * What is being counted ("Still water"). The buttons read "One less Still water" and "One more Still water", and
   * the new number is announced with it. Without it they read "One less" and "One more".
   */
  label?: string;
  /** Both buttons grey out and ignore taps. The number turns muted, which holds 4.5:1. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A minus button, a number and a plus button in a pill (the mockup's ".stepper"). Each button is 44 x 44 pt, with a
 * pressed fill. A button that cannot go further is disabled, in the muted icon colour, and is announced as disabled.
 * The number pops when it changes (not under Reduce Motion) and a screen reader is told the new number, because it
 * would otherwise hear the button's name again.
 *
 * The number is tabular, so it does not shift sideways as the digits change.
 */
export const Stepper = forwardRef<View, StepperProps>(function Stepper(
  { value, onChange, min = 0, max = 99, step = 1, label, disabled = false, style, testID },
  ref,
) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const scale = useSharedValue(1);
  const lastValue = useRef(value);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    if (reduceMotion) return;
    scale.value = withSequence(
      withTiming(POP_SCALE, timing(POP_UP_MS, 'spring')),
      withTiming(1, timing(POP_DOWN_MS, 'spring')),
    );
  }, [value, reduceMotion, scale]);

  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const canDecrease = !disabled && value - step >= min;
  const canIncrease = !disabled && value + step <= max;
  const noun = label ? ` ${label}` : '';

  const change = (next: number) => {
    onChange(next);
    AccessibilityInfo.announceForAccessibility(label ? `${label}, ${next}` : String(next));
  };

  const button = (kind: 'minus' | 'plus', enabled: boolean) => (
    <PressableScale
      accessibilityLabel={kind === 'minus' ? `One less${noun}` : `One more${noun}`}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      scaleTo={1}
      onPress={() => change(kind === 'minus' ? value - step : value + step)}
      style={({ pressed }) => [styles.button, pressed ? { backgroundColor: color.keyPressed } : null]}
    >
      <Icon name={kind} size={20} color={enabled ? color.lagoon : color.disabledIcon} />
    </PressableScale>
  );

  return (
    <View
      ref={ref}
      testID={testID}
      style={[styles.pill, { backgroundColor: color.fill, borderRadius: theme.radius.choice }, style]}
    >
      {button('minus', canDecrease)}
      <Animated.View style={popStyle}>
        <Text
          role="body"
          tone={disabled ? 'muted' : 'text'}
          tabular
          testID="stepper-value"
          style={styles.output}
        >
          {value}
        </Text>
      </Animated.View>
      {button('plus', canIncrease)}
    </View>
  );
});

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: GAP },
  button: { width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center' },
  output: { minWidth: MIN_OUTPUT_WIDTH, textAlign: 'center' },
});
