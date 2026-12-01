import React from 'react';
import { View } from 'react-native';

import { Card, GlassButton, Row, Text, useTheme } from '@/ui';

export interface ReorderItem {
  /** Unique within the list. */
  key: string;
  /** "Goal difference", "Team A". Also what the move buttons name ("Move Goal difference up"). */
  label: string;
  /** A flag or a logo before the label. */
  leading?: React.ReactNode;
  /** A line under the label. */
  subtitle?: string;
}

export interface ReorderListProps {
  testID: string;
  items: readonly ReorderItem[];
  /** The place number of the first item (a tie for 2nd and 3rd starts at 2). Default 1. */
  firstPlace?: number;
  /** The control is greyed out: no connection, or a request is out. */
  disabled?: boolean;
  /** `-1` moves the item up one place, `1` down. */
  onMove: (index: number, direction: -1 | 1) => void;
}

/**
 * A short list put in order with buttons, not by dragging (a drag cannot be done with a screen reader and is easy to miss with
 * a thumb): each row has a place number, the item, and "Up" and "Down" buttons that are 44 pt each. The first item cannot go
 * up and the last cannot go down; a button that cannot move is disabled and says so. Every button names its item:
 * "Move Goal difference up".
 */
export function ReorderList({ testID, items, firstPlace = 1, disabled = false, onMove }: ReorderListProps) {
  const { space } = useTheme();
  return (
    <Card testID={testID}>
      {items.map((item, index) => (
        <Row
          key={item.key}
          testID={`${testID}-item-${item.key}`}
          leading={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Text role="callout" tone="muted" tabular style={{ minWidth: space.xl, textAlign: 'center' }} testID={`${testID}-place-${item.key}`}>
                {firstPlace + index}
              </Text>
              {item.leading ?? null}
            </View>
          }
          separatorInset={item.leading ? 84 : 52}
          title={item.label}
          subtitle={item.subtitle}
          accessibilityLabel={`${ordinalWord(firstPlace + index)}, ${item.label}`}
          trailing={
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <GlassButton
                testID={`${testID}-up-${item.key}`}
                label="Up"
                accessibilityLabel={`Move ${item.label} up`}
                disabled={disabled || index === 0}
                onPress={() => onMove(index, -1)}
              />
              <GlassButton
                testID={`${testID}-down-${item.key}`}
                label="Down"
                accessibilityLabel={`Move ${item.label} down`}
                disabled={disabled || index === items.length - 1}
                onPress={() => onMove(index, 1)}
              />
            </View>
          }
        />
      ))}
    </Card>
  );
}

/** "Place 2" for a screen reader. */
function ordinalWord(place: number): string {
  return `Place ${place}`;
}
