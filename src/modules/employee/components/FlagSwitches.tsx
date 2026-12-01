import React from 'react';

import { Card, Row, Switch } from '@/ui';

export interface FlagOption {
  key: string;
  label: string;
}

export interface FlagSwitchesProps {
  /** The switches the server offers (`options.flags`), in its order. */
  flags: readonly FlagOption[];
  /** On or off by key. A key that is missing counts as off. */
  value: Record<string, boolean>;
  onChange: (key: string, next: boolean) => void;
  disabled?: boolean;
}

/**
 * The permission switches of the add and edit forms, one row each. The switch is the control (the row has no press of its
 * own, so the two never compete for the touch); its words are the row's title. The values are kept by the form and sent
 * with it: the server decides what each switch gives.
 */
export function FlagSwitches({ flags, value, onChange, disabled = false }: FlagSwitchesProps) {
  return (
    <Card separatorInset={16}>
      {flags.map((flag) => (
        <Row
          key={flag.key}
          testID={`flag-row-${flag.key}`}
          title={flag.label}
          chevron={false}
          trailing={
            <Switch
              testID={`flag-${flag.key}`}
              accessibilityLabel={flag.label}
              value={value[flag.key] === true}
              onChange={(next) => onChange(flag.key, next)}
              disabled={disabled}
            />
          }
        />
      ))}
    </Card>
  );
}
