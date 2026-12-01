import React from 'react';
import { View } from 'react-native';

import { addDays, todayYmd, ymd } from '@/features/datetime/mvt';
import { GlassButton, LinkButton, Text, useTheme } from '@/ui';

import { dayLong, dayTitle } from '../format';

export interface DateStepperProps {
  /** The day shown, `YYYY-MM-DD`. */
  value: string;
  onChange: (date: string) => void;
  testID?: string;
}

/**
 * The day of the guest list: "Today" by default, with a button for the day before and the day after, and a link back to today
 * when another day is shown. There is no date picker in the UI kit, and a person looks at one day at a time.
 */
export function DateStepper({ value, onChange, testID = 'guest-id-date' }: DateStepperProps) {
  const { space } = useTheme();
  const today = todayYmd();
  const step = (days: number) => onChange(ymd(addDays(value, days)));

  return (
    <View testID={testID} style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <GlassButton testID="guest-id-date-previous" icon="chev-l" accessibilityLabel="Previous day" onPress={() => step(-1)} />
        <View style={{ flex: 1, alignItems: 'center' }} accessible accessibilityLabel={dayLong(value)} accessibilityLiveRegion="polite">
          <Text role="section" tone="lagoon" testID="guest-id-date-title" style={{ textAlign: 'center' }}>
            {dayTitle(value, today)}
          </Text>
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {dayLong(value)}
          </Text>
        </View>
        <GlassButton testID="guest-id-date-next" icon="chev-r" accessibilityLabel="Next day" onPress={() => step(1)} />
      </View>
      {value !== today ? (
        <View style={{ alignItems: 'center' }}>
          <LinkButton testID="guest-id-date-today" label="Back to today" size="sm" onPress={() => onChange(today)} />
        </View>
      ) : null}
    </View>
  );
}
