import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { money } from '@/lib/format';
import { Card, Icon, PressableScale, Section, Skeleton, Text, useTheme } from '@/ui';

import { chargeLabel, groupByDay, outletName, timeAndCheck } from '../ledgerMath';
import type { LedgerTransaction } from '../types';

export interface ChargesListProps {
  /** The charges in the order to show them (the server sorts them: newest first for the person, oldest first for an administrator). */
  transactions: readonly LedgerTransaction[];
  /** The clock in epoch milliseconds, for "Today" and "Yesterday" (tests pass one). */
  now?: number;
  /**
   * Makes each charge a button that opens an edit (administrators only). Without it a charge row is plain content: the web has no
   * charge detail, so VoiceOver reads each one as one element. `opener` is the pressed row, for the sheet to give screen reader focus
   * back to when it closes.
   */
  onPressCharge?: (transaction: LedgerTransaction, opener: React.RefObject<View | null>) => void;
  /** Prefix of the test ids. */
  testID?: string;
}

/**
 * The charges grouped by day: a small heading per day ("Today · Sun 22 Nov") and a card of rows. A row has the outlet, the items (up to
 * two lines), the time and the check number, and the amount at the right in equal-width digits so the amounts line up. One element for a
 * screen reader: "Freedom Shop, 11 dollars 30 cents, shampoo and phone top-up card, 09:15, check 48302".
 */
export function ChargesList({ transactions, now, onPressCharge, testID = 'ledger-charges' }: ChargesListProps) {
  const { space } = useTheme();
  const groups = groupByDay(transactions, now);
  return (
    <View testID={testID} style={{ gap: space.xs }}>
      {groups.map((group) => (
        <Section key={group.key} title={group.heading} variant="small" testID={`${testID}-day-${group.key}`}>
          <Card separatorInset={space.lg}>
            {group.transactions.map((transaction) => (
              <ChargeRow
                key={transaction.id}
                transaction={transaction}
                onPress={onPressCharge ? (opener) => onPressCharge(transaction, opener) : undefined}
                testID={`${testID}-row-${transaction.id}`}
              />
            ))}
          </Card>
        </Section>
      ))}
    </View>
  );
}

interface ChargeRowProps {
  transaction: LedgerTransaction;
  onPress?: (opener: React.RefObject<View | null>) => void;
  testID: string;
}

function ChargeRow({ transaction, onPress, testID }: ChargeRowProps) {
  const { color } = useTheme();
  const ref = useRef<View>(null);
  const detail = timeAndCheck(transaction);
  const items = transaction.items.join(', ');

  const content = (
    <>
      <View style={styles.text}>
        <Text role="callout">{outletName(transaction)}</Text>
        {items !== '' ? (
          <Text role="caption" tone="muted" numberOfLines={2}>
            {items}
          </Text>
        ) : null}
        {detail !== '' ? (
          <Text role="caption" tone="muted" tabular>
            {detail}
          </Text>
        ) : null}
      </View>
      <Text role="body" tabular style={styles.amount}>
        {money(transaction.amount)}
      </Text>
      {onPress ? (
        <View style={styles.pencil}>
          <Icon name="pencil" size={18} color={color.chevron} />
        </View>
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View testID={testID} accessible accessibilityLabel={chargeLabel(transaction)} style={styles.row}>
        {content}
      </View>
    );
  }
  return (
    <PressableScale
      ref={ref}
      testID={testID}
      scaleTo={1}
      pressedOpacity={1}
      onPress={() => onPress(ref)}
      accessibilityRole="button"
      accessibilityLabel={`${chargeLabel(transaction)}. Edit the amount`}
      style={({ pressed }) => [styles.row, pressed ? { backgroundColor: color.pressed } : null]}
    >
      {content}
    </PressableScale>
  );
}

/** Three lines of the mockup's loading state: a 160 x 14 title, a 120 x 12 line and a 56 x 16 amount at the right. */
export function ChargesSkeleton({ rows = 3, testID = 'ledger-charges-skeleton' }: { rows?: number; testID?: string }) {
  const { space } = useTheme();
  return (
    <Card separatorInset={space.lg} testID={testID} accessible accessibilityLabel="Loading charges">
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.row} importantForAccessibility="no-hide-descendants">
          <View style={[styles.text, { gap: space.sm }]}>
            <Skeleton width={160} height={14} />
            <Skeleton width={120} height={12} />
          </View>
          <Skeleton width={56} height={16} />
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 58,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  amount: { flexShrink: 0, textAlign: 'right' },
  /** Lines the pencil up with the amount's first line (22 pt) instead of the top edge of the row. */
  pencil: { marginTop: 2 },
});
