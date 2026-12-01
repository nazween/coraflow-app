import React, { forwardRef, useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { duration, useTheme } from '@/ui/theme';

import { OK_GROW, timing, useCodeFeedback, useItemStatus, type CodeStatus } from './feedback';

/** ".pin-dot": 15 pt across with a 1.75 pt ring; the dots are 20 pt apart in a 16 pt high row. */
const DOT = 15;
const RING = 1.75;
const GAP = 20;
const ROW_HEIGHT = 16;
/** The default number of dots: a PIN is six digits. */
export const PIN_LENGTH = 6;

export interface PinDotsProps {
  /** How many digits have been entered, from 0 to `length`. */
  filled: number;
  /** How many dots there are. Default 6. */
  length?: number;
  /**
   * "idle" while the PIN is being typed. "error" for a wrong PIN: the dots turn red and shake (under Reduce Motion they
   * flash red instead), with the error haptic. "ok" for a right one: the dots turn teal one after another, 45 ms
   * apart, with the success haptic. Set it back to "idle" when the next digit is typed, so a second wrong PIN
   * shakes again.
   */
  status?: CodeStatus;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface PinDotProps {
  index: number;
  on: boolean;
  status: CodeStatus;
}

/**
 * One dot. Its parts are stacked layers, each with its own animated style: the lagoon ring and fill, and a red and a
 * teal copy of both that fade in for an error and a right PIN. The fill pops in with the mockup's "pinPop" curve
 * (under Reduce Motion it appears at once).
 */
function PinDot({ index, on, status }: PinDotProps) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const pop = useSharedValue(on ? 1 : 0);
  const { err, ok } = useItemStatus(status, index);

  useEffect(() => {
    // Under Reduce Motion the fill does not scale: it is there at once (the colour changes still fade).
    pop.value = reduceMotion ? (on ? 1 : 0) : withTiming(on ? 1 : 0, timing(duration.standard, 'pinPop'));
  }, [on, pop, reduceMotion]);

  // A right PIN also grows the fill to 1.18; under Reduce Motion nothing grows.
  const grow = reduceMotion ? 0 : OK_GROW;
  const baseFill = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const errRing = useAnimatedStyle(() => ({ opacity: err.value }));
  const errFill = useAnimatedStyle(() => ({ opacity: err.value, transform: [{ scale: pop.value }] }));
  const okRing = useAnimatedStyle(() => ({ opacity: ok.value }));
  const okFill = useAnimatedStyle(() => ({ opacity: ok.value, transform: [{ scale: pop.value * (1 + grow * ok.value) }] }));

  const ring = (tint: string) => ({ borderRadius: DOT / 2, borderWidth: RING, borderColor: tint });
  const fill = (tint: string) => ({ borderRadius: DOT / 2, backgroundColor: tint });

  return (
    <View testID={`pin-dot-${index}`} style={styles.dot}>
      <View style={[styles.layer, ring(color.lagoon)]} />
      <Animated.View testID={`pin-dot-${index}-ring-err`} style={[styles.layer, ring(color.danger), errRing]} />
      <Animated.View testID={`pin-dot-${index}-ring-ok`} style={[styles.layer, ring(color.tealInk), okRing]} />
      <Animated.View testID={`pin-dot-${index}-fill`} style={[styles.layer, fill(color.lagoon), baseFill]} />
      <Animated.View testID={`pin-dot-${index}-fill-err`} style={[styles.layer, fill(color.danger), errFill]} />
      <Animated.View testID={`pin-dot-${index}-fill-ok`} style={[styles.layer, fill(color.tealInk), okFill]} />
    </View>
  );
}

/**
 * The six dots under "Enter your PIN" (the mockup's ".pin-dots"). They fill as digits come in and give the feedback of
 * the PIN's result, which is the whole job of this component:
 *  - each digit added plays a light haptic and pops its dot in (340 ms);
 *  - an "error" status plays the error haptic, turns the dots red and shakes the row (360 ms); under Reduce Motion
 *    the shake is replaced by a flash of the red;
 *  - an "ok" status plays the success haptic and turns the dots teal with a 45 ms stagger.
 *
 * The pad that types the digits is PinPad, which plays no haptic of its own, so a digit is not buzzed twice. A screen
 * reader hears an image, "PIN, 3 of 6 digits entered": the colours repeat what the message under the dots says.
 */
export const PinDots = forwardRef<View, PinDotsProps>(function PinDots(
  { filled, length = PIN_LENGTH, status = 'idle', style, testID = 'pin-dots' },
  ref,
) {
  const shake = useCodeFeedback(filled, status);
  const count = Math.max(0, Math.min(length, Math.floor(filled)));

  return (
    <Animated.View
      ref={ref}
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`PIN, ${count} of ${length} digits entered`}
      style={[styles.row, style, shake]}
    >
      {Array.from({ length }, (_, index) => (
        <PinDot key={index} index={index} on={index < count} status={status} />
      ))}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: GAP, height: ROW_HEIGHT },
  dot: { width: DOT, height: DOT },
  layer: { ...StyleSheet.absoluteFill },
});
