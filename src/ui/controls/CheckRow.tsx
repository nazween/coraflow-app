import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';

import { CheckboxMark } from './Checkbox';

/** ".check-row": at least 44 pt high, 12 pt between the box and the words, 15 pt text. A row with a second line sets its own height with style. */
const MIN_HEIGHT = 44;
const GAP = 12;

export interface CheckRowProps {
  /** The words next to the box. Also what a screen reader says. */
  label: string;
  /** Checked or not. Controlled: the caller keeps the value. */
  value: boolean;
  /** Gets the new value when the row is tapped. */
  onChange: (value: boolean) => void;
  /** A second line under the label in muted ink (a department, a date). Spoken after the label. */
  description?: string;
  /** Something between the box and the words, such as an avatar. It is not part of the touch target's label. */
  leading?: React.ReactNode;
  /** Grey, and ignores taps. The words turn muted, which holds 4.5:1. */
  disabled?: boolean;
  /** Where the row sits. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A checkbox with its words, as one touch target (the mockup's ".check-row"): the whole row, at least 44 pt high and as
 * wide as its parent, toggles. The words wrap at large text sizes and the row grows. A screen reader hears one
 * checkbox with the label and the checked state. A tap plays a selection haptic.
 */
export const CheckRow = forwardRef<View, CheckRowProps>(function CheckRow(
  { label, value, onChange, description, leading, disabled = false, style, testID },
  ref,
) {
  return (
    <PressableScale
      ref={ref}
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={description ? `${label}, ${description}` : label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      scaleTo={1}
      haptic="selection"
      onPress={() => onChange(!value)}
      style={[styles.row, style]}
    >
      <CheckboxMark checked={value} disabled={disabled} />
      {leading}
      <View style={styles.words}>
        <Text role="subhead" tone={disabled ? 'muted' : 'text'}>
          {label}
        </Text>
        {description ? (
          <Text role="caption" tone="muted">
            {description}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: GAP, minHeight: MIN_HEIGHT, width: '100%' },
  words: { flex: 1 },
});
