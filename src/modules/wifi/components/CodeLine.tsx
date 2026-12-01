import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import { MASKED_CODE } from '../constants';
import { spokenCode } from '../format';

/** The mockup's ".rise": each part moves up 14 pt as it fades in, 45 ms after the one before, in 340 ms. */
export const PART_RISE_DISTANCE = 14;
export const PART_RISE_STEP_MS = 45;

/** Above this many characters the code is drawn at 34 pt instead of 40 pt (".wf-c.long"). */
export const LONG_CODE_LENGTH = 13;

const rising = { duration: duration.standard, easing: easing.ease, reduceMotion: ReduceMotion.Never };
const fading = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

/** The cross-fade between the dots and the code: 160 ms (".wf-c" transition). */
const SWAP_FADE_MS = 160;

function Part({ text, index, rise, long }: { text: string; index: number; rise: boolean; long: boolean }) {
  const { reduceMotion } = useTheme();
  const progress = useSharedValue(rise ? 0 : 1);

  useEffect(() => {
    if (!rise) return;
    // Reduce Motion keeps the fade and drops the travel.
    progress.value = withDelay(index * PART_RISE_STEP_MS, withTiming(1, reduceMotion ? fading : rising));
    // The entrance belongs to the moment the part first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: reduceMotion ? [] : [{ translateY: (1 - progress.value) * PART_RISE_DISTANCE }],
  }));

  return (
    <Animated.View style={animated}>
      <Text
        role="numeralL"
        tone="lagoon"
        tabular
        style={long ? { fontSize: 34, lineHeight: 39 } : undefined}
        // Each part is not read alone: the line has one label that says the whole code.
        importantForAccessibility="no"
      >
        {text}
      </Text>
    </Animated.View>
  );
}

export interface CodeLineProps {
  /** The two words and the digits ("coral", "moon", "47"), or the whole code as one piece. */
  parts: readonly string[];
  /** Ten dots instead of the code. */
  hidden: boolean;
  /** The old code while a new one is being applied: drawn at 35% opacity. */
  dimmed?: boolean;
  /** A new code has just landed: its parts rise one after another as they appear. Plain Show and Hide do not use it. */
  rise?: boolean;
}

/**
 * The code at display size, in its parts with 6 pt between them, or ten dots when it is hidden. The line is one accessibility
 * element: "Your WiFi code: coral moon 4 7, typed as one word", or "Code hidden". Showing and hiding cross-fade in 160 ms.
 */
export function CodeLine({ parts, hidden, dimmed = false, rise = false }: CodeLineProps) {
  const total = parts.join('').length;
  const long = total > LONG_CODE_LENGTH;
  return (
    <View
      testID="wifi-code"
      accessible
      accessibilityRole="text"
      accessibilityLabel={hidden ? 'Code hidden' : spokenCode(parts)}
      style={{ alignItems: 'center', opacity: dimmed ? 0.35 : 1 }}
    >
      {hidden ? (
        <Animated.View
          key="hidden"
          entering={FadeIn.duration(SWAP_FADE_MS).reduceMotion(ReduceMotion.Never)}
          style={{ flexDirection: 'row', justifyContent: 'center' }}
        >
          <Text role="numeralL" tone="lagoon" style={long ? { fontSize: 34, lineHeight: 39 } : undefined} importantForAccessibility="no">
            {MASKED_CODE}
          </Text>
        </Animated.View>
      ) : (
        <Animated.View
          key="shown"
          entering={FadeIn.duration(SWAP_FADE_MS).reduceMotion(ReduceMotion.Never)}
          style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 6 }}
        >
          {parts.map((part, index) => (
            <Part key={`${index}-${part}`} text={part} index={index} rise={rise} long={long} />
          ))}
        </Animated.View>
      )}
    </View>
  );
}
