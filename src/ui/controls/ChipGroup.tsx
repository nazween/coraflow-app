import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { type IconName } from '@/ui/Icon';

import { Chip } from './Chip';

/** ".chips": a wrapping row with 8 pt between chips, across and down. */
const GAP = 8;

export interface ChipOption {
  /** What onChange receives. Unique within the group. */
  value: string;
  label: string;
  icon?: IconName;
  /** A small number after the label, such as how many items the chip filters to. */
  count?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
}

interface ChipGroupCommon {
  options: readonly ChipOption[];
  /** Names the group for a screen reader ("Reason", "Notify me by"). */
  accessibilityLabel: string;
  /** Greys out every chip. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Pick one: a radio group. `value` is the chosen option's value, or null for none yet. */
export interface SingleChipGroupProps extends ChipGroupCommon {
  multiple?: false;
  value: string | null;
  /** Gets the tapped option's value (not called for the one already picked). */
  onChange: (value: string) => void;
}

/** Pick any number: each chip is a checkbox. `value` lists the chosen values; onChange gets the new list. */
export interface MultiChipGroupProps extends ChipGroupCommon {
  multiple: true;
  value: readonly string[];
  /** Gets the new list, in the order of `options`. */
  onChange: (value: string[]) => void;
}

export type ChipGroupProps = SingleChipGroupProps | MultiChipGroupProps;

/**
 * A wrapping row of Chips for picking one option (a radio group) or several (checkboxes). Controlled: the caller
 * keeps the value. Each chip is at least 44 pt high and the row wraps to as many lines as it needs, so it holds at
 * large text sizes.
 */
export const ChipGroup = forwardRef<View, ChipGroupProps>(function ChipGroup(props, ref) {
  const { options, accessibilityLabel, disabled = false, style, testID } = props;
  const multiple = props.multiple === true;

  const isSelected = (value: string): boolean => (props.multiple === true ? props.value.includes(value) : props.value === value);

  const toggle = (value: string): void => {
    if (props.multiple === true) {
      const picked = props.value.includes(value);
      const next = options.map((option) => option.value).filter((v) => (v === value ? !picked : props.value.includes(v)));
      props.onChange(next);
    } else if (props.value !== value) {
      props.onChange(value);
    }
  };

  return (
    <View
      ref={ref}
      testID={testID}
      accessibilityRole={multiple ? undefined : 'radiogroup'}
      accessibilityLabel={accessibilityLabel}
      style={[styles.row, style]}
    >
      {options.map((option) => (
        <Chip
          key={option.value}
          label={option.label}
          icon={option.icon}
          count={option.count}
          accessibilityLabel={option.accessibilityLabel}
          selected={isSelected(option.value)}
          selectionRole={multiple ? 'checkbox' : 'radio'}
          disabled={disabled || option.disabled}
          onPress={() => toggle(option.value)}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
});
