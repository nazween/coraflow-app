import React from 'react';
import { View } from 'react-native';

import { StatusPill } from '@/features/workflow';
import { formatDate } from '@/features/datetime';
import { Card, Icon, IconCircle, PressableScale, Text, useTheme } from '@/ui';

import type { GatePassRow as Row } from '../schemas';
import { itemsLabel, pillFor, supplierLine } from '../stage';

export interface GatePassRowProps {
  pass: Row;
  onPress: (pass: Row) => void;
  /** Leaves out the card around the row (the Inbox section draws its own). Default: a card of its own, with room below. */
  bare?: boolean;
}

/** What a screen reader says for a row: "Gate pass GP-0012, Test Supplier, 3 items, Waiting for Finance, 22 Nov 2026". */
export function rowSummary(pass: Row, statusLabel: string): string {
  const day = formatDate(pass.date);
  return [`Gate pass ${pass.number}`, supplierLine(pass), itemsLabel(pass.items_count), statusLabel, day].filter((part) => part !== '').join(', ');
}

/** The line under the supplier: the reference, the day, the number of items. */
export function rowDetail(pass: Row): string {
  const reference = pass.reference.value.trim() === '' ? '' : `${pass.reference.type === 'PO Number' ? 'PO' : 'Ref'} ${pass.reference.value}`;
  return [reference, formatDate(pass.date), itemsLabel(pass.items_count)].filter((part) => part !== '').join(' · ');
}

/**
 * One gate pass in a list, as the mockup's ".ap-row": the pass number and the supplier, the reference, the day and the number
 * of items, and the stage as a pill with an icon and a word. The whole row is the button; it is at least 84 pt high and grows
 * with the text.
 */
export const GatePassRow = React.memo(function GatePassRow({ pass, onPress, bare = false }: GatePassRowProps) {
  const { color, space } = useTheme();
  const status = pillFor(pass);

  const row = (
    <PressableScale
      testID={`gate-pass-row-${pass.id}`}
      scaleTo={1}
      pressedOpacity={1}
      accessibilityRole="button"
      accessibilityLabel={rowSummary(pass, status.label)}
      accessibilityHint="Opens the gate pass"
      onPress={() => onPress(pass)}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          minHeight: 84,
          paddingVertical: 13,
          paddingStart: space.lg,
          paddingEnd: 14,
        },
        pressed ? { backgroundColor: color.pressed } : null,
      ]}
    >
      <IconCircle icon="gate" tone={pass.can.approve ? 'sand' : 'sky'} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{`${pass.number} · ${supplierLine(pass)}`}</Text>
        <Text role="caption" tone="muted">
          {rowDetail(pass)}
        </Text>
        <StatusPill {...status} style={{ alignSelf: 'flex-start', marginTop: 6 }} testID={`gate-pass-status-${pass.id}`} />
      </View>
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );

  if (bare) return row;
  return <Card style={{ marginBottom: space.md }}>{row}</Card>;
});
