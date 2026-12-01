import React, { forwardRef } from 'react';
import type { TextInput } from 'react-native';

import { Field } from '@/ui';

/** What the placeholder of a field with a stored key says. A stored key itself is never shown anywhere. */
export const SAVED_PLACEHOLDER = 'Saved · type to replace';

export interface SecretFieldProps {
  label: string;
  /** What is being typed now. It starts empty on every open: the screen never fills this field with a stored key. */
  value: string;
  onChange: (value: string) => void;
  /** The server says a key is stored (`key_configured`, `configured`, `token_configured`). */
  configured: boolean;
  /** The placeholder of a field with nothing stored. */
  emptyPlaceholder?: string;
  /** What is wrong, in a sentence, from the server's 422. */
  error?: string;
  hint?: string;
  disabled?: boolean;
  testID?: string;
}

/**
 * The field of a key or token (decision D12). It is secure (the text is dots until revealed), empty when the screen opens
 * and its placeholder tells whether something is stored: "Saved · type to replace". Saving with it empty sends no key, so
 * the stored one stays. It switches off everything a phone might do with a secret that was typed here: no suggestions,
 * no autofill and no capital letters.
 */
export const SecretField = forwardRef<TextInput, SecretFieldProps>(function SecretField(
  { label, value, onChange, configured, emptyPlaceholder = 'Paste it here', error, hint, disabled, testID },
  ref,
) {
  return (
    <Field
      ref={ref}
      testID={testID}
      label={label}
      value={value}
      onChange={onChange}
      secure
      disabled={disabled}
      error={error}
      hint={hint ?? (configured ? 'Leave this empty to keep the saved one.' : undefined)}
      placeholder={configured ? SAVED_PLACEHOLDER : emptyPlaceholder}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      autoComplete="off"
      textContentType="none"
      importantForAutofill="no"
    />
  );
});
