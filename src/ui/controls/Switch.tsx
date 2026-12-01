import React, { forwardRef, useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { PressableScale } from '@/ui/primitives/PressableScale';
import { duration, useTheme } from '@/ui/theme';

import { timing } from './feedback';

/** From the mockup's ".switch": 51 x 31, a 16 radius, a 27 pt knob 2 pt in from the edge that travels 20 pt. */
export const SWITCH_WIDTH = 51;
export const SWITCH_HEIGHT = 31;
const KNOB = 27;
const INSET = 2;
const TRAVEL = 20;
/** The "on" mark: a 1.75 x 11 bar 13 pt from the left. The "off" mark: a 10 pt ring 9 pt from the right. */
const ON_MARK = { left: 13, top: 10, width: 1.75, height: 11 } as const;
const OFF_MARK = { right: 9, top: 10, size: 10, ring: 1.75 } as const;
/** A disabled switch is dimmed. It has no text, so the 4.5:1 text rule does not apply; its label belongs to the row. */
const DISABLED_OPACITY = 0.5;

export interface SwitchProps {
  /** On or off. Controlled: the caller keeps the value. */
  value: boolean;
  /** Gets the new value when the switch is tapped. */
  onChange: (value: boolean) => void;
  /** What the switch turns on or off ("Haptics", "Notify me by email"). Required: a switch has no text of its own. */
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** Dimmed, and ignores taps. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The on/off switch of the mockup: a 51 x 31 track, a 27 pt knob that travels 20 pt in 320 ms on the soft spring, a
 * track that is tealInk when on and `switchOff` when off. The state is not colour alone: an "on" bar and an "off" ring
 * are drawn on the track, as the mockup does.
 *
 * A screen reader hears a switch with its checked state. A change plays a selection haptic. Under Reduce Motion the
 * knob jumps and the track and marks fade. The touch area grows to 44 pt: leave 7 pt above and below it free of
 * clipping parents (Android does not deliver touches outside a parent's bounds).
 */
export const Switch = forwardRef<View, SwitchProps>(function Switch(
  { value, onChange, accessibilityLabel, accessibilityHint, disabled = false, style, testID },
  ref,
) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const travel = useSharedValue(value ? 1 : 0);
  const fade = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    const target = value ? 1 : 0;
    travel.value = reduceMotion ? target : withTiming(target, timing(duration.morph, 'springSoft'));
    fade.value = withTiming(target, timing(duration.fade));
  }, [value, reduceMotion, travel, fade]);

  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: travel.value * TRAVEL }] }));
  const onLayerStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const onMarkStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const offMarkStyle = useAnimatedStyle(() => ({ opacity: 1 - fade.value }));

  // The knob is white in both schemes: card is white in light, text is white in dark.
  const knob = theme.isDark ? color.text : color.card;

  return (
    <PressableScale
      ref={ref}
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      scaleTo={1}
      haptic="selection"
      onPress={() => onChange(!value)}
      style={[styles.root, disabled ? styles.disabled : null, style]}
    >
      <View style={[styles.track, { backgroundColor: color.switchOff }]}>
        <Animated.View testID="switch-on-layer" style={[styles.track, styles.layer, { backgroundColor: color.tealInk }, onLayerStyle]} />
        <Animated.View
          testID="switch-on-mark"
          style={[
            styles.onMark,
            { backgroundColor: theme.solidInk },
            onMarkStyle,
          ]}
        />
        <Animated.View
          testID="switch-off-mark"
          style={[styles.offMark, { borderColor: color.lineStrong }, offMarkStyle]}
        />
        <Animated.View testID="switch-knob" style={[styles.knob, { backgroundColor: knob }, theme.shadow.knob, knobStyle]} />
      </View>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  root: { width: SWITCH_WIDTH, height: SWITCH_HEIGHT, borderRadius: SWITCH_HEIGHT / 2 },
  disabled: { opacity: DISABLED_OPACITY },
  track: { width: SWITCH_WIDTH, height: SWITCH_HEIGHT, borderRadius: 16 },
  layer: { position: 'absolute', top: 0, left: 0 },
  onMark: {
    position: 'absolute',
    left: ON_MARK.left,
    top: ON_MARK.top,
    width: ON_MARK.width,
    height: ON_MARK.height,
    borderRadius: 1,
  },
  offMark: {
    position: 'absolute',
    right: OFF_MARK.right,
    top: OFF_MARK.top,
    width: OFF_MARK.size,
    height: OFF_MARK.size,
    borderRadius: OFF_MARK.size / 2,
    borderWidth: OFF_MARK.ring,
  },
  knob: { position: 'absolute', top: INSET, left: INSET, width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
});
