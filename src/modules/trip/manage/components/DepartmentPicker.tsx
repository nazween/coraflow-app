import React from 'react';
import { View } from 'react-native';

import { ChipGroup, Field, Text, useTheme } from '@/ui';

import { useDepartmentChoices } from '../hooks';
import { DEPARTMENT_MAX } from '../schemas';

export interface DepartmentPickerProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  testID?: string;
}

/**
 * The department of a department trip. The chips are the departments the person can pick from: their own, and, for a person who
 * may read the list of departments, all of them. There is no list for an ordinary head of department, so a department can also
 * be typed (a chip fills the field, and the field shows what will be sent). Only the people of that department are told about the
 * trip.
 */
export function DepartmentPicker({ value, onChange, onBlur, error, testID = 'trip-department' }: DepartmentPickerProps) {
  const { space } = useTheme();
  const { names } = useDepartmentChoices();
  const chosen = names.includes(value.trim()) ? value.trim() : null;

  return (
    <View style={{ gap: space.md }} testID={testID}>
      {names.length > 0 ? (
        <View style={{ gap: space.sm }}>
          <Text role="caption" tone="muted">
            Choose a department
          </Text>
          <ChipGroup
            testID={`${testID}-chips`}
            accessibilityLabel="Department"
            options={names.map((name) => ({ value: name, label: name }))}
            value={chosen}
            onChange={onChange}
          />
        </View>
      ) : null}
      <Field
        testID={`${testID}-field`}
        label="Department"
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        error={error}
        hint="Use the department's name as it is on the staff list."
        maxLength={DEPARTMENT_MAX + 20}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
      />
    </View>
  );
}
