import React, { forwardRef } from 'react';
import { View } from 'react-native';

import { money } from '@/lib/format';
import { Icon, Pill, PressableScale, Row, Text, useTheme } from '@/ui';

import { managedRowLabel, monthRowLabel, whoLine } from '../format';
import type { ManagedMonth, Month } from '../schemas';

/** Where the line above a row without a leading part starts in a card. */
export const ROW_SEPARATOR_INSET = 16;

/**
 * One of the last six months: the month in words, the amount at the right in equal-width digits, and the month's notes under it.
 * The row is not a button (the website has no detail behind it), so a screen reader reads it as one line: "November 2026, $1,500.50.
 * Paid with the November salary."
 *
 * The month that is running now is marked "Current" with an icon and a word, as the website marks it. The pill is drawn, but not
 * read on its own: its word is the start of the row's line.
 */
export function MonthRow({ month, isCurrent }: { month: Month; isCurrent: boolean }) {
  return (
    <Row
      testID={`service-charge-month-${month.id}`}
      title={month.month_name}
      value={money(month.amount, month.currency)}
      subtitle={month.notes ?? undefined}
      accessibilityLabel={monthRowLabel(month, isCurrent)}
      trailing={
        isCurrent ? (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Pill testID="service-charge-current" label="Current" icon="calcheck" tone="lagoon" />
          </View>
        ) : undefined
      }
    />
  );
}

interface ManagedMonthRowProps {
  month: ManagedMonth;
  onPress: () => void;
  /** Greyed out and silent: while the phone is offline or a write is on its way. */
  disabled?: boolean;
  /** Read by the Card the row sits in: where the line above this row starts. */
  separatorInset?: number;
}

/**
 * One month of the manage list. A press opens the month's form. It shows more than the public row does: who added the month and who
 * last updated it, with the date, because that is what the manager's page of the website lists.
 *
 * It is built like the kit's `Row` (the same padding, the same 58 pt least height, no fixed height) with one more line: the kit's row
 * has a single line under its title. It turns grey while it is held and does not shrink, as a row does.
 */
export const ManagedMonthRow = forwardRef<View, ManagedMonthRowProps>(function ManagedMonthRow({ month, onPress, disabled = false }, ref) {
  const { color, space } = useTheme();
  const who = whoLine(month);
  return (
    <PressableScale
      ref={ref}
      testID={`service-charge-manage-row-${month.id}`}
      accessibilityRole="button"
      accessibilityLabel={managedRowLabel(month)}
      accessibilityHint="Change its amount or notes, or delete it"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      scaleTo={1}
      pressedOpacity={1}
      style={({ pressed }) => [
        {
          minHeight: space.rowMinHeight,
          paddingVertical: 10,
          paddingLeft: 16,
          paddingRight: 14,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
        },
        pressed ? { backgroundColor: color.pressed } : null,
      ]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md }}>
          <Text role="callout" style={{ flex: 1, flexShrink: 1 }}>
            {month.month_name}
          </Text>
          <Text role="callout" tone="lagoon" tabular style={{ flexShrink: 0 }}>
            {money(month.amount, month.currency)}
          </Text>
        </View>
        {who ? (
          <Text role="caption" tone="muted">
            {who}
          </Text>
        ) : null}
        {month.notes ? (
          <Text role="caption" tone="muted">
            {month.notes}
          </Text>
        ) : null}
      </View>
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );
});
