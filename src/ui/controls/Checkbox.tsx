import React, { forwardRef, useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { PressableScale } from '@/ui/primitives/PressableScale';
import { useTheme } from '@/ui/theme';

import { timing } from './feedback';

/** ".cbox": 24 pt, a 7 radius, a 1.75 pt ring; the tick is 18 pt with a 2.8 stroke. */
const BOX = 24;
const BOX_RADIUS = 7;
const RING = 1.75;
const TICK_SIZE = 18;
const TICK_STROKE = 2.8;
/** The tick's path on the 24 grid ("m6 12.5 4 4 8-9"). */
const TICK_PATH = 'm6 12.5 4 4 8-9';
/** The tick is drawn by a wipe from left to right over 240 ms and the fill fades over 180 ms (".cbox" transitions). */
const DRAW_MS = 240;
const FILL_MS = 180;

export interface CheckboxMarkProps {
  checked: boolean;
  /** The grey look of a disabled box. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Just the picture of a checkbox, with no touch handling and hidden from screen readers: a 24 pt rounded box that is a
 * ring when empty and a solid tealInk square with a tick that wipes in from the left when checked. CheckRow and Checkbox
 * are the controls; use this inside something that is already a control.
 *
 * Under Reduce Motion the tick is there at once and the fill fades.
 */
export function CheckboxMark({ checked, disabled = false, style }: CheckboxMarkProps) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const fill = useSharedValue(checked ? 1 : 0);
  const draw = useSharedValue(checked ? 1 : 0);

  useEffect(() => {
    const target = checked ? 1 : 0;
    fill.value = withTiming(target, timing(FILL_MS));
    draw.value = reduceMotion ? target : withTiming(target, timing(DRAW_MS));
  }, [checked, reduceMotion, fill, draw]);

  const fillStyle = useAnimatedStyle(() => ({ opacity: fill.value }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: 1 - fill.value }));
  // The tick draws left to right: a clip that widens, which the Jest tests can read (an animated SVG prop they cannot).
  const wipeStyle = useAnimatedStyle(() => ({ width: TICK_SIZE * draw.value }));

  // Solid ink on the tealInk fill (white in light, the dark background in dark); muted on the grey disabled fill.
  const tick = disabled ? color.muted : theme.solidInk;

  return (
    <View
      testID="checkbox-mark"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.box, style]}
    >
      <Animated.View
        testID="checkbox-ring"
        style={[styles.layer, { borderWidth: RING, borderColor: disabled ? color.sep : color.lineStrong }, ringStyle]}
      />
      <Animated.View
        testID="checkbox-fill"
        style={[styles.layer, { backgroundColor: disabled ? color.fill2 : color.tealInk }, fillStyle]}
      />
      <View style={styles.tickSlot}>
        <Animated.View testID="checkbox-tick-wipe" style={[styles.wipe, wipeStyle]}>
          <Svg width={TICK_SIZE} height={TICK_SIZE} viewBox="0 0 24 24">
            <Path
              testID="checkbox-tick"
              d={TICK_PATH}
              fill="none"
              stroke={tick}
              strokeWidth={TICK_STROKE}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Animated.View>
      </View>
    </View>
  );
}

export interface CheckboxProps {
  /** Checked or not. Controlled: the caller keeps the value. */
  value: boolean;
  /** Gets the new value when the box is tapped. */
  onChange: (value: boolean) => void;
  /** What the box is for ("Accept the terms"). Required: a lone box has no text of its own. */
  accessibilityLabel: string;
  /** Grey, and ignores taps. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A checkbox with no text next to it: the 24 pt mark centred in a 44 x 44 pt touch area. For a box with a label use
 * CheckRow, whose whole row is the touch target. A screen reader hears a checkbox with its checked state. A tap plays a
 * selection haptic.
 */
export const Checkbox = forwardRef<View, CheckboxProps>(function Checkbox(
  { value, onChange, accessibilityLabel, disabled = false, style, testID },
  ref,
) {
  return (
    <PressableScale
      ref={ref}
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      scaleTo={0.92}
      haptic="selection"
      onPress={() => onChange(!value)}
      style={[styles.touch, style]}
    >
      <CheckboxMark checked={value} disabled={disabled} />
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  box: { width: BOX, height: BOX, borderRadius: BOX_RADIUS, alignItems: 'center', justifyContent: 'center' },
  layer: { ...StyleSheet.absoluteFill, borderRadius: BOX_RADIUS },
  tickSlot: { width: TICK_SIZE, height: TICK_SIZE },
  wipe: { height: TICK_SIZE, overflow: 'hidden' },
  touch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
