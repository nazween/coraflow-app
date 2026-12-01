import React, { forwardRef, useMemo } from 'react';
import type { TextInput } from 'react-native';

import { Field } from '@/ui';

import { displayToValue, isoToDisplay, maskDateInput } from '../dates';

export interface DateFieldProps {
  /** A caps label above the field; also what a screen reader says. */
  label: string;
  /** The date as ISO `YYYY-MM-DD`, an empty string, or the unfinished text the person is typing. */
  value: string;
  /**
   * Gets the ISO date once a complete, real date has been typed; an empty string for no text; and the masked text itself
   * while it is unfinished or impossible, so the form's rules can say what is wrong.
   */
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** What is wrong, in a sentence. */
  error?: string;
  /** Help under the field. Default: how to type it. */
  hint?: string;
  disabled?: boolean;
  testID?: string;
}

/**
 * A date typed as `DD-MM-YYYY` (the UI kit has no date picker). It takes and gives an ISO date, shows the hyphens for the
 * person as digits are typed, and opens the numeric keyboard. It keeps no state of its own: what is on screen is worked out
 * from `value`, so a form reset or a value from the server shows at once.
 */
export const DateField = forwardRef<TextInput, DateFieldProps>(function DateField(
  { label, value, onChange, onBlur, error, hint = 'Day, month, year', disabled, testID },
  ref,
) {
  const shown = useMemo(() => maskDateInput(isoToDisplay(value)), [value]);
  return (
    <Field
      ref={ref}
      testID={testID}
      label={label}
      value={shown}
      onChange={(text) => onChange(displayToValue(text))}
      onBlur={onBlur}
      error={error}
      hint={hint}
      disabled={disabled}
      placeholder="DD-MM-YYYY"
      keyboardType="number-pad"
      maxLength={10}
      autoComplete="off"
      autoCorrect={false}
      textContentType="none"
    />
  );
});
