import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { Card, Icon, Row, Sheet, Text, useTheme } from '@/ui';

export interface InlineErrorProps {
  message?: string;
  testID?: string;
}

/** An error line under a control that has no outline of its own: red words with an alert icon, never colour alone. */
export function InlineError({ message, testID }: InlineErrorProps) {
  const { color, space } = useTheme();
  if (!message) return null;
  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      accessible
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingTop: space.xs }}
    >
      <Icon name="alert" size={16} color={color.danger} />
      <Text role="caption" tone="danger" style={{ flex: 1 }}>
        {message}
      </Text>
    </View>
  );
}

export interface FormLabelProps {
  children: string;
}

/** The caps label above a control that is not a text field (the field's own label is drawn by `Field`). */
export function FormLabel({ children }: FormLabelProps) {
  const { space } = useTheme();
  return (
    <Text role="caption" tone="muted" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ paddingBottom: space.xs }}>
      {children}
    </Text>
  );
}

export interface ChoiceRowProps {
  /** "Department". */
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  /** Shown while nothing is chosen. */
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  testID?: string;
}

/**
 * One choice from a short list, as a row that opens a sheet (the UI kit has no select). The sheet lists the options with a
 * tick on the chosen one; picking one closes it. A value that is not in the list (a department that was renamed since the job
 * was saved) is still shown and still offered, so opening a job never loses what it has.
 */
export function ChoiceRow({ label, value, options, onChange, placeholder = 'Choose', error, disabled, testID }: ChoiceRowProps) {
  const { color } = useTheme();
  const [open, setOpen] = useState(false);
  const opener = useRef<View>(null);
  const choices = value !== '' && !options.includes(value) ? [value, ...options] : options;

  return (
    <View>
      <Row
        ref={opener}
        testID={testID}
        title={label}
        value={value === '' ? placeholder : value}
        disabled={disabled}
        onPress={() => setOpen(true)}
        accessibilityLabel={`${label}, ${value === '' ? placeholder : value}`}
        accessibilityHint="Opens the list of choices"
      />
      <Sheet visible={open} onClose={() => setOpen(false)} title={label} opener={opener} detents={['fit', 'large']}>
        <Card>
          {choices.map((choice) => (
            <Row
              key={choice}
              title={choice}
              trailing={choice === value ? <Icon name="check" size={22} color={color.skyInk} /> : undefined}
              accessibilityRole="radio"
              accessibilityState={{ checked: choice === value }}
              chevron={false}
              onPress={() => {
                onChange(choice);
                setOpen(false);
              }}
            />
          ))}
        </Card>
      </Sheet>
      <InlineError message={error} testID={testID ? `${testID}-error` : undefined} />
    </View>
  );
}
