import React from 'react';
import { View } from 'react-native';

import { CheckRow, Stepper, Text, useTheme } from '@/ui';

import type { Sheet } from '../api';
import type { Catalog, CatalogEntry } from '../schemas';
import { MAX_COUNT } from './hooks';

export interface CounterListProps {
  catalog: Catalog;
  sheet: Sheet;
  /** The counters are read only: no visit yet, the visit is locked, or an outcome that holds no counters is picked. */
  disabled: boolean;
  onCount: (key: string, value: number) => void;
  onBeddings: (value: boolean) => void;
  testID?: string;
}

function CounterRow({ entry, value, disabled, onChange }: { entry: CatalogEntry; value: number; disabled: boolean; onChange: (value: number) => void }) {
  const { space } = useTheme();
  return (
    <View
      testID={`hk-counter-${entry.key}`}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: space.hit }}
    >
      <Text role="subhead" style={{ flex: 1 }} tone={disabled ? 'muted' : 'text'}>
        {entry.label}
      </Text>
      <Stepper label={entry.label} value={value} onChange={onChange} min={0} max={MAX_COUNT} disabled={disabled} testID={`hk-stepper-${entry.key}`} />
    </View>
  );
}

function total(entries: readonly CatalogEntry[], sheet: Sheet): number {
  return entries.reduce((sum, entry) => sum + (sheet.counters[entry.key] ?? 0), 0);
}

/**
 * The linen and item counters of a card, from the catalog the server sends (the TV box's list, so never a fixed list here): Towels with
 * "Beddings changed", then Items when the list has any. A counter is a `Stepper` with the name of the thing, so a screen reader hears
 * "One more Bath towel". While the sheet is read only the numbers stay visible and the buttons are off.
 */
export function CounterList({ catalog, sheet, disabled, onCount, onBeddings, testID = 'hk-counters' }: CounterListProps) {
  const { space } = useTheme();
  const towels = total(catalog.towels, sheet) + (sheet.beddings_change ? 1 : 0);
  const items = total(catalog.items, sheet);

  return (
    <View testID={testID} style={{ gap: space.md }}>
      <View style={{ gap: space.xs }}>
        <Text role="callout" tone="lagoon" accessibilityRole="header">
          {towels > 0 ? `Linen and towels (${towels})` : 'Linen and towels'}
        </Text>
        {catalog.towels.map((entry) => (
          <CounterRow
            key={entry.key}
            entry={entry}
            value={sheet.counters[entry.key] ?? 0}
            disabled={disabled}
            onChange={(value) => onCount(entry.key, value)}
          />
        ))}
        <CheckRow testID="hk-beddings" label="Beddings changed" value={sheet.beddings_change} disabled={disabled} onChange={onBeddings} />
      </View>
      {catalog.items.length > 0 ? (
        <View style={{ gap: space.xs }}>
          <Text role="callout" tone="lagoon" accessibilityRole="header">
            {items > 0 ? `Items (${items})` : 'Items'}
          </Text>
          {catalog.items.map((entry) => (
            <CounterRow
              key={entry.key}
              entry={entry}
              value={sheet.counters[entry.key] ?? 0}
              disabled={disabled}
              onChange={(value) => onCount(entry.key, value)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
