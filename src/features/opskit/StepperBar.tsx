import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, PressableScale, Text, useTheme } from '@/ui';

/** The size of an arrow button: 44 x 44 with a 22 radius, the mockup's ".cl-step". */
export const STEP_BUTTON_SIZE = 44;

export interface StepperBarProps {
  /** The line in the middle, 17 pt, for example "21 Nov – 20 Dec". */
  label: string;
  /** The small line under it, 13 pt and muted. */
  caption?: string | null;
  /** What a screen reader says for the left arrow ("Previous period"). */
  previousLabel: string;
  /** What a screen reader says for the right arrow ("Next period"). */
  nextLabel: string;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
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
 * Two arrows with a label between them, as the mockup's period stepper (ADDITIONS.md 6.3, ".cl-period"): 44 x 44 round
 * buttons in lagoon ink (the disabled one in the grey of disabled icons), a 17 pt label with equal-width digits, and a 13 pt muted
 * caption. A step plays the selection haptic. Period and month steppers are this with their own words.
 *
 * A screen reader reads the label and the caption as one line, and a Reduce Motion setting changes nothing here: the label simply
 * changes. The arrows stay on screen when they cannot be used, so the bar does not jump; they are announced as dimmed.
 */
export function StepperBar({
  label,
  caption,
  previousLabel,
  nextLabel,
  canGoPrevious,
  canGoNext,
  onPrevious,
  onNext,
  style,
  testID = 'stepper-bar',
}: StepperBarProps) {
  const spoken = caption ? `${label}, ${caption}` : label;
  return (
    <View testID={testID} style={[styles.row, style]}>
      <Arrow icon="chev-l" label={previousLabel} enabled={canGoPrevious} onPress={onPrevious} testID={`${testID}-previous`} />
      <View
        accessible
        accessibilityLabel={spoken}
        accessibilityLiveRegion="polite"
        style={styles.middle}
        testID={`${testID}-middle`}
      >
        <Text role="body" tone="lagoon" tabular style={styles.label} testID={`${testID}-label`}>
          {label}
        </Text>
        {caption ? (
          <Text role="caption" tone="muted" style={styles.caption} testID={`${testID}-caption`}>
            {caption}
          </Text>
        ) : null}
      </View>
      <Arrow icon="chev-r" label={nextLabel} enabled={canGoNext} onPress={onNext} testID={`${testID}-next`} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  arrow: {
    width: STEP_BUTTON_SIZE,
    height: STEP_BUTTON_SIZE,
    borderRadius: STEP_BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  middle: {
    flex: 1,
    alignItems: 'center',
  },
  label: {
    textAlign: 'center',
  },
  caption: {
    textAlign: 'center',
  },
});
