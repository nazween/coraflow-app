import React from 'react';
import { View } from 'react-native';

import { Card, CheckRow, Pill, Row, Text, useTheme } from '@/ui';

import type { ChecklistItem } from '../../schemas';

/** The 56 pt rows of the kitchen: big targets for wet hands. */
export const ROW_HEIGHT = 56;

const FREQUENCY: Record<string, string> = { D: 'Daily', W: 'Weekly', M: 'Monthly' };
const PERIOD: Record<string, string> = { W: 'week', M: 'month' };

/** "Daily", "Weekly" or "Monthly". */
export function frequencyLabel(item: Pick<ChecklistItem, 'frequency'>): string {
  return FREQUENCY[item.frequency] ?? 'Daily';
}

/** The second line of an area: how often it is cleaned, and when it was already done this week or month. */
export function describeArea(item: ChecklistItem): string {
  const base = frequencyLabel(item);
  const period = PERIOD[item.frequency];
  return !item.due && period ? `${base} · already done this ${period}` : base;
}

export interface ChecklistProps {
  items: readonly ChecklistItem[];
  /**
   * The ticked area ids. Given, the list is a form field: each area is a 56 pt tick row. Left out, the list is a read-only
   * status list (the board's "Cleaning areas").
   */
  selected?: readonly number[];
  onToggle?: (id: number, on: boolean) => void;
  disabled?: boolean;
  /** Read-only list: the areas already cleaned today (ticked on the day's checklist). */
  cleanedToday?: ReadonlySet<number>;
  testID?: string;
}

/**
 * The cleaning areas of an outlet (`board.checklist`). As a field of the cleaning checklist form it is a list of tick rows; on the
 * board it is a status list, each area saying Done or Due in words and an icon.
 */
export function Checklist({ items, selected, onToggle, disabled = false, cleanedToday, testID = 'fsms-checklist' }: ChecklistProps) {
  const { space } = useTheme();
  if (items.length === 0) {
    return (
      <Text role="subhead" tone="muted" testID={`${testID}-empty`}>
        No cleaning areas are set up for this outlet. An FSMS admin adds them in Settings, Cleaning areas.
      </Text>
    );
  }

  if (selected !== undefined) {
    return (
      <Card testID={testID}>
        {items.map((item) => (
          <CheckRow
            key={item.id}
            testID={`${testID}-${item.id}`}
            label={item.name}
            description={describeArea(item)}
            value={selected.includes(item.id)}
            disabled={disabled}
            onChange={(on) => onToggle?.(item.id, on)}
            style={{ minHeight: ROW_HEIGHT, paddingHorizontal: space.lg }}
          />
        ))}
      </Card>
    );
  }

  return (
    <Card testID={testID}>
      {items.map((item) => {
        const done = cleanedToday?.has(item.id) === true || !item.due;
        return (
          <Row
            key={item.id}
            testID={`${testID}-${item.id}`}
            title={item.name}
            subtitle={describeArea(item)}
            chevron={false}
            trailing={
              <View>
                <Pill
                  label={done ? 'Done' : 'Due'}
                  icon={done ? 'check-circle' : 'clock'}
                  tone={done ? 'teal' : 'sky'}
                  testID={`${testID}-${item.id}-status`}
                />
              </View>
            }
            style={{ minHeight: ROW_HEIGHT }}
          />
        );
      })}
    </Card>
  );
}
