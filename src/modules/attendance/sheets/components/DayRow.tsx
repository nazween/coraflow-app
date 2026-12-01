import React, { forwardRef } from 'react';
import { View } from 'react-native';

import { Icon, Row, Text, useTheme } from '@/ui';

import { dayTypeLabel, type DayTypeChoice, type SheetDay } from '../../schemas';
import { dayTitle, daySummary, spokenDay } from '../format';

export interface DayRowProps {
  row: SheetDay;
  dayTypes: readonly DayTypeChoice[];
  /** The Maldives day of the service day, so the row can say "Today". */
  today?: string;
  /** What the server refused in this day, so the row is marked: an icon and a word. */
  problem?: string;
  /** Makes the row a button that opens the day's editor. Left out, the row is plain content (a sheet that cannot be changed). */
  onPress?: (date: string) => void;
  /** Read by the Card, which starts the line above this row at this inset (a row without an icon starts at 16). */
  separatorInset?: number;
  testID?: string;
}

/**
 * One day of the sheet as a compact row: the weekday and date, the type of day, the first "in" and last "out", the overtime, and a
 * mark when the day was changed from the usual times. The eight times are in the day's editor; a phone cannot show the whole grid.
 * The row's view is handed out through `ref`, so a screen can send screen reader focus back to the row that opened the editor.
 */
export const DayRow = forwardRef<View, DayRowProps>(function DayRow({ row, dayTypes, today, problem, onPress, testID }: DayRowProps, ref) {
  const { color } = useTheme();
  const typeLabel = dayTypeLabel(row.type, dayTypes);
  const summary = daySummary(row, typeLabel);
  const title = row.date === today ? `${dayTitle(row.date)} · Today` : dayTitle(row.date);
  const spoken = [
    spokenDay(row.date),
    typeLabel,
    row.type === 'work' ? summary : '',
    row.edited ? 'changed from the usual times' : '',
    problem ? `needs fixing: ${problem}` : '',
  ]
    .filter((part) => part !== '')
    .join(', ');

  const marks =
    row.edited || problem ? (
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {problem ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="alert" size={14} color={color.danger} />
            <Text role="caption" tone="danger">
              Needs fixing
            </Text>
          </View>
        ) : null}
        {row.edited ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="pencil" size={14} color={color.muted} />
            <Text role="caption" tone="muted">
              Edited
            </Text>
          </View>
        ) : null}
      </View>
    ) : undefined;

  return (
    <Row
      ref={ref}
      testID={testID ?? `attendance-day-${row.date}`}
      title={title}
      subtitle={row.type === 'work' ? summary : undefined}
      value={typeLabel}
      trailing={marks}
      onPress={onPress ? () => onPress(row.date) : undefined}
      chevron={onPress !== undefined}
      accessibilityLabel={spoken}
      accessibilityHint={onPress ? 'Opens the day to change it' : undefined}
    />
  );
});
