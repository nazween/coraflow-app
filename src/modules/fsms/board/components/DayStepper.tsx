import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatLong } from '@/features/datetime';
import { Icon, PressableScale, Text, useTheme } from '@/ui';

import { dayLabel, stepDay } from '../dates';

/** The size of an arrow button: 44 x 44 with a 22 radius, as the period stepper's. */
export const DAY_STEP_SIZE = 44;

export interface DayStepperProps {
  /** The day on screen, `Y-m-d`. */
  date: string;
  /** Today, `Y-m-d`: the next arrow stops here, because nothing can be recorded for a day that has not come. */
  today: string;
  onChange: (date: string) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface ArrowProps {
  icon: 'chev-l' | 'chev-r';
  label: string;
  enabled: boolean;
  onPress: () => void;
  testID: string;
}

function Arrow({ icon, label, enabled, onPress, testID }: ArrowProps) {
  const { color } = useTheme();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      haptic="selection"
      onPress={onPress}
      scaleTo={0.92}
      style={({ pressed }) => [styles.arrow, pressed && enabled ? { backgroundColor: color.fill } : null]}
    >
      <Icon name={icon} size={24} color={enabled ? color.lagoon : color.disabledIcon} strokeWidth="strong" />
    </PressableScale>
  );
}

/**
 * Steps through the days of the board: "Today", "Yesterday", "Sun 22 Nov", with the whole date under it. The next arrow is dimmed
 * on today (the board never looks beyond it); the arrows stay on screen so the bar does not jump.
 */
export function DayStepper({ date, today, onChange, style, testID = 'fsms-day' }: DayStepperProps) {
  const label = dayLabel(date, today);
  const long = formatLong(date);
  const canNext = date < today;
  const named = label === 'Today' || label === 'Yesterday';
  return (
    <View testID={testID} style={[styles.row, style]}>
      <Arrow icon="chev-l" label="Previous day" enabled onPress={() => onChange(stepDay(date, -1))} testID={`${testID}-previous`} />
      <View
        accessible
        accessibilityLabel={long ? `${label}, ${long}` : label}
        accessibilityLiveRegion="polite"
        style={styles.middle}
        testID={`${testID}-middle`}
      >
        <Text role="callout" tone="lagoon" tabular style={styles.label} testID={`${testID}-label`}>
          {label}
        </Text>
        {named ? (
          <Text role="caption" tone="muted" style={styles.label}>
            {long.replace(/^[A-Za-z]+, /, '')}
          </Text>
        ) : null}
      </View>
      <Arrow icon="chev-r" label="Next day" enabled={canNext} onPress={() => onChange(stepDay(date, 1))} testID={`${testID}-next`} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { width: DAY_STEP_SIZE, height: DAY_STEP_SIZE, borderRadius: DAY_STEP_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, alignItems: 'center' },
  label: { textAlign: 'center' },
});
