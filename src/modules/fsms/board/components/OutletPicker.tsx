import React from 'react';
import { View } from 'react-native';

import { ChipGroup, Text, useTheme } from '@/ui';

import type { Outlet } from '../../schemas';

export interface OutletPickerProps {
  /** The outlets the server lists for this person: nothing else is offered. */
  outlets: readonly Outlet[];
  outletId: number | null;
  onChange: (outletId: number) => void;
  testID?: string;
}

/**
 * The outlet of the board. A person who works in several picks one (the pick is remembered); a person with one outlet sees its
 * name, so the board always says which kitchen it is about.
 */
export function OutletPicker({ outlets, outletId, onChange, testID = 'fsms-outlets' }: OutletPickerProps) {
  const { space } = useTheme();
  if (outlets.length === 0) return null;

  if (outlets.length === 1) {
    return (
      <View testID={testID} style={{ gap: space.xs }}>
        <Text role="caption" tone="muted">
          Outlet
        </Text>
        <Text role="callout" tone="lagoon" testID={`${testID}-only`}>
          {outlets[0].name}
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: space.sm }}>
      <Text role="caption" tone="muted">
        Outlet
      </Text>
      <ChipGroup
        testID={testID}
        accessibilityLabel="Outlet"
        options={outlets.map((outlet) => ({ value: String(outlet.id), label: outlet.name }))}
        value={outletId === null ? null : String(outletId)}
        onChange={(value) => onChange(Number(value))}
      />
    </View>
  );
}
