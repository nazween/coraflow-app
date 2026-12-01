/**
 * A stand-in for the date and time picker, for the form tests of this folder only. The real field opens a sheet with a month grid
 * and a time wheel (the datetime kit has its own tests for that); here a form test just types the ISO text it wants. The error
 * and the earliest moment the screen asks for are drawn as text, so a test can read them.
 *
 *   jest.mock('@/features/datetime', () => ({
 *     ...jest.requireActual('@/features/datetime'),
 *     DateTimeField: require('../testing/stubDateTime').StubDateTimeField,
 *   }));
 */
import React, { forwardRef } from 'react';
import { Text, TextInput } from 'react-native';

interface StubProps {
  value?: string | null;
  onChange: (value: string) => void;
  onBlur?: () => void;
  label?: string;
  error?: string;
  minDate?: string;
  testID?: string;
}

export const StubDateTimeField = forwardRef<TextInput, StubProps>(function StubDateTimeField({ value, onChange, onBlur, label, error, minDate, testID }, ref) {
  return (
    <>
      <TextInput ref={ref} testID={testID} accessibilityLabel={label} value={value ?? ''} onChangeText={onChange} onBlur={onBlur} />
      <Text testID={`${testID}-min`}>{minDate ?? ''}</Text>
      {error ? <Text testID={`${testID}-error`}>{error}</Text> : null}
    </>
  );
});
