import React from 'react';
import { View } from 'react-native';

import { ChipGroup, Switch, Text, useTheme, type ChipOption } from '@/ui';

export interface SwitchRowProps {
  label: string;
  /** A second line under the label, muted. */
  description?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

/** A line of words with a switch at its right: the switch is 51 pt wide and 44 pt high, and names itself by the label. */
export function SwitchRow({ label, description, value, onChange, disabled = false, testID }: SwitchRowProps) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 }} testID={testID}>
      <View style={{ flex: 1, gap: space.xs }}>
        <Text role="body">{label}</Text>
        {description ? (
          <Text role="caption" tone="muted">
            {description}
          </Text>
        ) : null}
      </View>
      <Switch value={value} onChange={onChange} accessibilityLabel={label} disabled={disabled} testID={testID ? `${testID}-switch` : undefined} />
    </View>
  );
}

export interface ChipPickerProps {
  /** The small caps line above the chips. */
  label: string;
  options: readonly ChipOption[];
  value: string | null;
  onChange: (value: string) => void;
  disabled?: boolean;
  hint?: string;
  testID?: string;
}

/** A caption, a wrapping row of chips where one is picked, and a line of help under them. */
export function ChipPicker({ label, options, value, onChange, disabled = false, hint, testID }: ChipPickerProps) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <Text role="caption" tone="muted">
        {label}
      </Text>
      <ChipGroup
        accessibilityLabel={label}
        options={options}
        value={value}
        onChange={onChange}
        disabled={disabled}
        testID={testID ? `${testID}-chips` : undefined}
      />
      {hint ? (
        <Text role="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
