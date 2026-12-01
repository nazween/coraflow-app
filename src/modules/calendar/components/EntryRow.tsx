import React, { useRef } from 'react';
import { View } from 'react-native';

import { Icon, Pill, PressableScale, Text, useTheme } from '@/ui';

import { rowTime, spokenRow, titleOf } from '../format';
import { isWaiting, type CalendarEntry } from '../types';

export interface EntryRowProps {
  entry: CalendarEntry;
  /** The day the row is listed under, `YYYY-MM-DD`: a multi-day entry says "From 09:00", "All day" or "Until 11:00" for it. */
  day: string;
  /** The row was pressed: open the entry's sheet. Gets the row's own view, so the sheet can give screen reader focus back to it. */
  onPress: (opener: React.RefObject<View | null>) => void;
  testID?: string;
}

/** The width of the colour bar. A bar is a shape, never a background for text. */
export const BAR_WIDTH = 5;

/**
 * One entry of a day as a row: a bar in the entry's colour, the title, the time (and the place) under it. At least 58 pt high
 * and taller as the text grows. It is a button that opens the entry's sheet. An entry that was added on this phone and has not
 * reached the server yet says "Waiting to send".
 */
export function EntryRow({ entry, day, onPress, testID }: EntryRowProps) {
  const { color, space } = useTheme();
  const ref = useRef<View>(null);
  const waiting = isWaiting(entry);
  const time = rowTime(entry, day);
  const subtitle = [time, entry.location].filter((part) => part !== '').join(' · ');
  const label = `${spokenRow(entry, day)}${waiting ? ', waiting to send' : ''}`;

  return (
    <PressableScale
      ref={ref}
      testID={testID ?? 'calendar-row'}
      scaleTo={1}
      pressedOpacity={1}
      onPress={() => onPress(ref)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the entry"
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'stretch',
          gap: space.md,
          minHeight: space.rowMinHeight,
          paddingVertical: space.sm,
          paddingStart: space.lg,
          paddingEnd: space.md,
        },
        pressed ? { backgroundColor: color.pressed } : null,
      ]}
    >
      <View
        testID={`${testID ?? 'calendar-row'}-bar`}
        style={{ width: BAR_WIDTH, borderRadius: BAR_WIDTH / 2, backgroundColor: entry.color }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', gap: space.xs / 2 }}>
        <Text role="callout">{titleOf(entry)}</Text>
        {subtitle !== '' ? (
          <Text role="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {waiting ? (
        <View style={{ justifyContent: 'center' }}>
          <Pill icon="clock" tone="grey" label="Waiting to send" testID={`${testID ?? 'calendar-row'}-waiting`} />
        </View>
      ) : (
        <View style={{ justifyContent: 'center' }}>
          <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
        </View>
      )}
    </PressableScale>
  );
}
