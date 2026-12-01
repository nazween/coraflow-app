import React from 'react';
import { StyleSheet, View } from 'react-native';

import { DateField } from '@/features/opskit';
import { GlassButton, LinkButton, useTheme } from '@/ui';

import { shiftDay } from '../schemas';

export interface DayStepperProps {
  /** The day shown. Null while the server's default (the service day) is still on its way, or while none is picked. */
  value: string | null;
  /** The new day, "YYYY-MM-DD". */
  onChange: (day: string) => void;
  /**
   * Back to the server's default (the service day). While a day is picked, a link with `resetLabel` shows for it, and the calendar
   * offers Clear. Leave it out for a day that must always be set.
   */
  onReset?: () => void;
  /** Default "Service day". */
  resetLabel?: string;
  /** Not tappable: the phone is offline, or nothing can be read yet. */
  disabled?: boolean;
  testID?: string;
}

/**
 * The date stepper of the admin boards: one day back, the day itself (a date field that opens the calendar), one day forward, and a way
 * back to the service day. The two arrows are 44 pt round buttons with their own names, and the day is read by a screen reader as
 * "Date, Tue 24 Nov 2026".
 *
 *     <DayStepper testID="hk-admin-date" value={shown} onChange={setPicked} onReset={picked ? () => setPicked(null) : undefined} />
 */
export function DayStepper({ value, onChange, onReset, resetLabel = 'Service day', disabled = false, testID = 'day-stepper' }: DayStepperProps) {
  const { space } = useTheme();
  const previous = shiftDay(value, -1);
  const next = shiftDay(value, 1);
  const change = (day: string) => {
    if (day === '') onReset?.();
    else onChange(day);
  };
  return (
    <View testID={testID} style={{ gap: space.xs }}>
      <View style={[styles.row, { gap: space.md }]}>
        <GlassButton
          testID={`${testID}-prev`}
          icon="chev-l"
          accessibilityLabel="Previous day"
          disabled={disabled || previous === null}
          onPress={() => {
            if (previous) onChange(previous);
          }}
        />
        <DateField
          testID={`${testID}-field`}
          style={styles.field}
          value={value}
          onChange={change}
          placeholder="Service day"
          accessibilityLabel="Date"
          disabled={disabled}
          clearable={onReset !== undefined}
        />
        <GlassButton
          testID={`${testID}-next`}
          icon="chev-r"
          accessibilityLabel="Next day"
          disabled={disabled || next === null}
          onPress={() => {
            if (next) onChange(next);
          }}
        />
      </View>
      {onReset ? (
        <LinkButton testID={`${testID}-reset`} label={resetLabel} size="sm" onPress={onReset} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  field: { flex: 1 },
});
