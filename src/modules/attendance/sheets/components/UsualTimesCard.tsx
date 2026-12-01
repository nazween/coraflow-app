import React from 'react';
import { View } from 'react-native';

import { TimeField } from '@/features/opskit';
import { Button, Card, ChipGroup, Text, useTheme } from '@/ui';

import type { UsualTimeKey, UsualTimes } from '../../schemas';
import { weekdayShort } from '../format';

const SHIFTS: readonly { title: string; hint: string | null; from: UsualTimeKey; to: UsualTimeKey }[] = [
  { title: 'Shift 01', hint: null, from: 'shift1_in', to: 'shift1_out' },
  { title: 'Break', hint: 'Optional', from: 'break_in', to: 'break_out' },
  { title: 'Shift 02', hint: 'Optional, for split shifts', from: 'shift2_in', to: 'shift2_out' },
];

const WEEKDAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: weekdayShort(n) }));

/** "09:00 – 18:00", "09:00" or "–". */
function rangeText(from: string | null, to: string | null): string {
  if (from && to) return `${from} – ${to}`;
  return from ?? to ?? '–';
}

/** "Fri", "Fri, Sat" or "None". */
export function weeklyOffText(days: readonly number[]): string {
  return days.length > 0 ? days.map(weekdayShort).join(', ') : 'None';
}

export interface UsualTimesCardProps {
  usual: UsualTimes;
  /** Shows the time fields and the weekday chips; left out, the card is a plain summary. */
  editable?: boolean;
  onTime?: (key: UsualTimeKey, value: string | null) => void;
  onWeeklyOff?: (days: number[]) => void;
  /** "Copy usual times to work days". Shown only to an editable card. */
  onCopy?: () => void;
  /** What the server refused, by the server's field name ("usual.shift1_in", "usual.weekly_off_days"). */
  errors?: Readonly<Record<string, string>>;
  testID?: string;
}

/**
 * The duty time of a sheet: the usual times and the weekly days off. Days that were not changed by hand follow them, and the next
 * sheet starts from them. Read only for a sheet nobody may fill in; otherwise the six times and the seven weekday chips, and the action
 * that writes the usual times into every working day.
 */
export function UsualTimesCard({ usual, editable = false, onTime, onWeeklyOff, onCopy, errors = {}, testID = 'attendance-usual' }: UsualTimesCardProps) {
  const { space } = useTheme();

  if (!editable) {
    return (
      <Card padded testID={testID}>
        <View style={{ gap: space.md }}>
          {SHIFTS.map((shift) => (
            <View key={shift.from} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }} accessible accessibilityLabel={`${shift.title}: ${rangeText(usual[shift.from], usual[shift.to])}`}>
              <Text role="subhead" tone="muted">
                {shift.title}
              </Text>
              <Text role="subhead" tabular>
                {rangeText(usual[shift.from], usual[shift.to])}
              </Text>
            </View>
          ))}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }} accessible accessibilityLabel={`Weekly off: ${weeklyOffText(usual.weekly_off_days)}`}>
            <Text role="subhead" tone="muted">
              Weekly off
            </Text>
            <Text role="subhead">{weeklyOffText(usual.weekly_off_days)}</Text>
          </View>
        </View>
      </Card>
    );
  }

  return (
    <Card padded testID={testID}>
      <View style={{ gap: space.lg }}>
        <Text role="subhead" tone="muted">
          Your usual times and weekly off days. Days you have not changed follow them, and your next sheet starts from them.
        </Text>
        {SHIFTS.map((shift) => (
          <View key={shift.from} style={{ gap: space.xs }}>
            <Text role="subhead" accessibilityRole="header">
              {shift.title}
              {shift.hint ? ` (${shift.hint})` : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <TimeField
                  testID={`attendance-usual-${shift.from}`}
                  label="From"
                  clearable
                  value={usual[shift.from]}
                  onChange={(value) => onTime?.(shift.from, value === '' ? null : value)}
                  error={errors[`usual.${shift.from}`]}
                  accessibilityLabel={`${shift.title} from`}
                />
              </View>
              <View style={{ flex: 1 }}>
                <TimeField
                  testID={`attendance-usual-${shift.to}`}
                  label="To"
                  clearable
                  value={usual[shift.to]}
                  onChange={(value) => onTime?.(shift.to, value === '' ? null : value)}
                  error={errors[`usual.${shift.to}`]}
                  accessibilityLabel={`${shift.title} to`}
                />
              </View>
            </View>
          </View>
        ))}
        <View style={{ gap: space.sm }}>
          <Text role="subhead" accessibilityRole="header">
            Weekly off
          </Text>
          <ChipGroup
            multiple
            testID="attendance-usual-off"
            accessibilityLabel="Weekly off days"
            options={WEEKDAY_OPTIONS}
            value={usual.weekly_off_days.map(String)}
            onChange={(next) => onWeeklyOff?.(next.map(Number))}
          />
          {errors['usual.weekly_off_days'] ? (
            <Text role="caption" tone="danger" accessibilityRole="alert">
              {errors['usual.weekly_off_days']}
            </Text>
          ) : null}
        </View>
        {onCopy ? (
          <Button
            testID="attendance-copy-usual"
            variant="secondary"
            size="sm"
            icon="copy"
            label="Copy usual times to work days"
            onPress={onCopy}
          />
        ) : null}
      </View>
    </Card>
  );
}
