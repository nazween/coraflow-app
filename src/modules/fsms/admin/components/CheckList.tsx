import React from 'react';

import { Card, CheckRow } from '@/ui';

export interface CheckOption {
  value: string;
  label: string;
  /** A second line under the label: a form's reference, an outlet's kitchens. */
  description?: string;
}

export interface CheckListProps {
  options: readonly CheckOption[];
  /** The values ticked. Controlled: the caller keeps them. */
  value: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  testID?: string;
}

/** `value` with `item` added or taken out. */
export function toggleIn(value: readonly string[], item: string): string[] {
  return value.includes(item) ? value.filter((entry) => entry !== item) : [...value, item];
}

/** A card of tick rows: a list where several can be on at once. Each row is 56 pt and names itself to a screen reader. */
export function CheckList({ options, value, onChange, disabled = false, testID }: CheckListProps) {
  return (
    <Card testID={testID}>
      {options.map((option) => (
        <CheckRow
          key={option.value}
          testID={testID ? `${testID}-${option.value}` : undefined}
          label={option.label}
          description={option.description}
          value={value.includes(option.value)}
          disabled={disabled}
          onChange={() => onChange(toggleIn(value, option.value))}
        />
      ))}
    </Card>
  );
}
