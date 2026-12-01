import React from 'react';
import { View } from 'react-native';

import { money } from '@/lib/format';
import { Card, CountUp, Skeleton, Text, useTheme } from '@/ui';

import { amountSpoken, heroLabel, type ShownMonth } from '../format';

/**
 * The latest amount: a white card with the month and the currency as the eyebrow, the amount as a 52 pt numeral in the display face
 * with equal-width digits that counts up from zero (the one bold element of the screen, as the amount is on the City Ledger of the
 * mockup, ADDITIONS.md 6.3), and the month's notes under it.
 *
 * The card is one element for a screen reader, read in the order it is drawn: what the amount is, for which month, how much, and the
 * notes. The numeral's own label is the final amount, so nothing is read out while it counts.
 */
export function HeroCard({ month }: { month: ShownMonth }) {
  const { space } = useTheme();
  return (
    <Card testID="service-charge-hero" padded accessible accessibilityRole="text" accessibilityLabel={heroLabel(month)}>
      <Text testID="service-charge-hero-month" role="caption" tone="muted">
        {`${month.month_name} · ${month.currency}`}
      </Text>
      <CountUp
        testID="service-charge-amount"
        value={month.amount}
        role="numeralXL"
        format={(value) => money(value, month.currency)}
        accessibilityLabel={amountSpoken(month)}
        style={{ marginTop: space.xs, marginBottom: space.md }}
      />
      <Text testID="service-charge-hero-caption" role="subhead" tone="muted">
        Service charge
      </Text>
      {month.notes ? (
        <Text testID="service-charge-hero-notes" role="subhead" tone="muted" style={{ marginTop: space.sm }}>
          {month.notes}
        </Text>
      ) : null}
    </Card>
  );
}

/**
 * The footprint of the hero card while nothing can be painted yet: the eyebrow, the 57 pt line of the numeral (the line height of its
 * role), and the two lines under it. That is the size of a month with a note of one line: when a month without notes arrives the card
 * is one line shorter, and what is under it moves up by that line. Hidden from screen readers; the group around it says "Loading".
 */
export function HeroSkeleton() {
  const { space } = useTheme();
  return (
    <Card padded>
      <View>
        <Skeleton width={188} height={17} />
        <Skeleton width={214} height={57} style={{ marginTop: space.xs }} />
        <Skeleton width={112} height={20} style={{ marginTop: space.md }} />
        <Skeleton width={230} height={20} style={{ marginTop: space.sm }} />
      </View>
    </Card>
  );
}
