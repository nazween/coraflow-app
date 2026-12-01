import React from 'react';
import { View } from 'react-native';

import { Field, Icon, Stepper, Text, useTheme } from '@/ui';

import type { NumberRule } from '../schemas';

export interface NumberRowProps {
  title: string;
  /** What the number is for, in a sentence. The range is added after it. */
  description?: string;
  /** The unit that follows the range ("minutes", "KB"). */
  unit?: string;
  /** The range the server accepts. */
  rule: NumberRule;
  /** The text of the field. A number is kept as text while it is typed, and turned into a number on save. */
  value: string;
  onChange: (next: string) => void;
  /** "stepper" for a small range (1 to 72); "field" (default) for a number that is typed. */
  variant?: 'field' | 'stepper';
  /** The message under the row: the form's own, or the server's for this field. */
  error?: string;
  disabled?: boolean;
  testID?: string;
}

/** "5 to 1440 minutes". */
export function rangeText(rule: NumberRule, unit?: string): string {
  return `${rule.min} to ${rule.max}${unit ? ` ${unit}` : ''}`;
}

/**
 * One whole-number setting of a form: its name, what it does and the range the server accepts, and either a typed field or a
 * stepper. The message under it is the form's rule or the server's sentence for this field. Inside a padded card.
 */
export function NumberRow({
  title,
  description,
  unit,
  rule,
  value,
  onChange,
  variant = 'field',
  error,
  disabled = false,
  testID = 'number-row',
}: NumberRowProps) {
  const { color, space } = useTheme();
  const hint = description ? `${description} ${rangeText(rule, unit)}.` : `${rangeText(rule, unit)}.`;

  if (variant === 'field') {
    return (
      <View testID={testID} style={{ paddingHorizontal: space.lg, paddingTop: space.md }}>
        <Field
          testID={`${testID}-input`}
          label={title}
          value={value}
          onChange={onChange}
          keyboardType="number-pad"
          inputMode="numeric"
          returnKeyType="done"
          disabled={disabled}
          hint={hint}
          error={error}
        />
      </View>
    );
  }

  const parsed = Number(value);
  const shown = Number.isFinite(parsed) ? parsed : rule.min;
  return (
    <View testID={testID} style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="callout">{title}</Text>
          <Text role="caption" tone="muted">
            {hint}
          </Text>
        </View>
        <Stepper
          testID={`${testID}-stepper`}
          value={shown}
          min={rule.min}
          max={rule.max}
          label={title}
          disabled={disabled}
          onChange={(next) => onChange(String(next))}
        />
      </View>
      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Icon name="alert" size={16} color={color.danger} />
          <Text role="caption" tone="danger" style={{ flexShrink: 1 }}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
