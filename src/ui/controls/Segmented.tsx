import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { duration, useTheme } from '@/ui/theme';

import { timing } from './feedback';

/** From the mockup's ".seg": 44 pt high, 3 pt of padding at the sides and around the thumb, a 14 radius track. */
const HEIGHT = 44;
const PAD = 3;
/** ".seg .thumb": 11 radius, and 300 ms: the position on the soft spring, the width on the ease. */
const THUMB_MS = 300;
/** ".seg .cnt": at least 20 pt, 10 radius, 5 pt of side padding. */
const COUNT_SIZE = 20;

export interface SegmentOption {
  /** What onChange receives. Unique within the control. */
  value: string;
  /** The words on the segment: short, as it shares the width with the others. */
  label: string;
  /** A small number after the label, such as how many items are in that tab. */
  count?: number;
  /** What a screen reader says instead of the label (and count). */
  accessibilityLabel?: string;
}

export interface SegmentedProps {
  /** Two to five segments. */
  options: readonly SegmentOption[];
  /** The `value` of the chosen segment. */
  value: string;
  /** Gets the value of the segment that was tapped (not called for the one already chosen). */
  onChange: (value: string) => void;
  /** Names the group for a screen reader ("ID type", "Status"). Required: the segments alone do not say what they choose. */
  accessibilityLabel: string;
  /** Not tappable. The labels turn muted, which holds 4.5:1; the thumb stays so the choice can still be read. */
  disabled?: boolean;
  /** Where the control sits: margins, width. It fills the width it is given. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A segmented control of two to five equal segments with a thumb that slides to the chosen one (300 ms; the position
 * on the soft spring). A screen reader hears a radio group, and each segment as a radio button with its checked and
 * disabled state. Tapping a new segment plays a selection haptic.
 *
 * Under Reduce Motion the thumb does not travel: it appears at the new segment with a fade.
 *
 * The colours keep 4.5:1 in both schemes: muted labels on the track, lagoon on the thumb. In dark the thumb is lighter
 * than the track (keyPressed on fill) as iOS does it; in light it is a white card on fill2.
 */
export const Segmented = forwardRef<View, SegmentedProps>(function Segmented(
  { options, value, onChange, accessibilityLabel, disabled = false, style, testID },
  ref,
) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  if (__DEV__ && (options.length < 2 || options.length > 5)) {
    console.warn(`Segmented takes two to five options, not ${options.length}.`);
  }

  const found = options.findIndex((option) => option.value === value);
  const index = Math.max(0, found);
  const [trackWidth, setTrackWidth] = useState(0);
  const segmentWidth = trackWidth > 0 ? (trackWidth - PAD * 2) / options.length : 0;

  const x = useSharedValue(0);
  const width = useSharedValue(0);
  const appear = useSharedValue(1);
  // No thumb when the value matches no segment, so the eye is not shown a choice that no radio has.
  const hasChoice = found >= 0;
  const shown = useSharedValue(hasChoice ? 1 : 0);
  const placed = useRef(false);

  useEffect(() => {
    shown.value = hasChoice ? 1 : 0;
  }, [hasChoice, shown]);

  useEffect(() => {
    if (segmentWidth <= 0) return;
    const nextX = PAD + index * segmentWidth;
    if (!placed.current) {
      // The first measurement: put the thumb there, do not slide in from the corner.
      placed.current = true;
      x.value = nextX;
      width.value = segmentWidth;
    } else if (reduceMotion) {
      x.value = nextX;
      width.value = segmentWidth;
      appear.value = 0;
      appear.value = withTiming(1, timing(duration.fade));
    } else {
      x.value = withTiming(nextX, timing(THUMB_MS, 'springSoft'));
      width.value = withTiming(segmentWidth, timing(THUMB_MS, 'ease'));
    }
  }, [index, segmentWidth, reduceMotion, x, width, appear]);

  const thumbStyle = useAnimatedStyle(() => ({
    width: width.value,
    opacity: appear.value * shown.value,
    transform: [{ translateX: x.value }],
  }));

  const track = theme.isDark ? color.fill : color.fill2;
  const thumb = theme.isDark ? color.keyPressed : color.card;

  return (
    <View
      ref={ref}
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      onLayout={(event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: track, borderRadius: theme.radius.seg }, style]}
    >
      <Animated.View
        testID="segmented-thumb"
        pointerEvents="none"
        style={[styles.thumb, { backgroundColor: thumb, borderRadius: theme.radius.segThumb }, theme.shadow.segThumb, thumbStyle]}
      />
      {options.map((option) => {
        const selected = option.value === value;
        const tone = disabled || !selected ? 'muted' : 'lagoon';
        const hasCount = typeof option.count === 'number';
        // Muted on the tinted pill over the dark thumb is only 3.6:1, so a disabled chosen count drops the pill
        // and sits on the thumb itself (4.5:1 or more in both schemes).
        const countFill = disabled && selected ? 'transparent' : color.lagoonTint;
        return (
          <PressableScale
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.accessibilityLabel ?? (hasCount ? `${option.label}, ${option.count}` : option.label)}
            accessibilityState={{ checked: selected, disabled }}
            disabled={disabled}
            scaleTo={1}
            haptic={selected ? undefined : 'selection'}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={styles.segment}
          >
            <Text role="subhead" tone={tone} style={styles.label}>
              {option.label}
            </Text>
            {hasCount ? (
              <View style={[styles.count, { backgroundColor: countFill }]}>
                <Text role="caption" tone={tone} tabular style={styles.countText}>
                  {option.count}
                </Text>
              </View>
            ) : null}
          </PressableScale>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  track: { flexDirection: 'row', minHeight: HEIGHT, paddingHorizontal: PAD },
  thumb: { position: 'absolute', top: PAD, bottom: PAD, left: 0 },
  segment: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 4,
    minHeight: HEIGHT,
  },
  label: { flexShrink: 1, textAlign: 'center' },
  count: {
    minWidth: COUNT_SIZE,
    minHeight: COUNT_SIZE,
    borderRadius: COUNT_SIZE / 2,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { textAlign: 'center' },
});
