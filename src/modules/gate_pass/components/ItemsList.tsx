import React, { useRef } from 'react';
import { View } from 'react-native';

import { Card, Icon, PressableScale, Text, useTheme } from '@/ui';

import { quantityLabel, type ItemValues } from '../schemas';
import { returnLine } from '../stage';

export interface ItemsListProps {
  items: readonly ItemValues[];
  /**
   * Opens an item for editing. Left out, the rows are plain text (the review step). `opener` is the row that was pressed, so
   * the item sheet can give screen reader focus back to it when it closes.
   */
  onEdit?: (item: ItemValues, opener: View | null) => void;
  /** Takes an item off the pass. Left out, there is no remove button. */
  onRemove?: (item: ItemValues) => void;
  testID?: string;
}

/** The second line of an item: the reason, then the serial number and the return day when there are some. */
export function itemDetail(item: ItemValues): string {
  const serial = item.serialNumber.trim() === '' ? null : `S/N ${item.serialNumber.trim()}`;
  return [item.reason.trim(), serial, returnLine(item.estimatedReturnDate)].filter((part): part is string => !!part).join(' · ');
}

/** What a screen reader says for an item: "Item 2: Cable drum, 3 Each. Needs repair. Return by Tue 15 Dec 2026". */
export function itemSummary(item: ItemValues, index: number): string {
  const detail = itemDetail(item);
  return `Item ${index + 1}: ${item.description.trim()}, ${quantityLabel(item.quantity, item.unit)}${detail === '' ? '' : `. ${detail}`}`;
}

/**
 * The items of a pass as rows in one card: the description, the reason under it, and the quantity with its unit at the end.
 * In the editor a row opens the item sheet and has a remove button of its own (44 pt, next to the row, never inside it); in the
 * review the rows are text only.
 */
export function ItemsList({ items, onEdit, onRemove, testID = 'gate-pass-items' }: ItemsListProps) {
  const { color, space } = useTheme();
  const rows = useRef(new Map<string, View>());

  return (
    <Card testID={testID} separatorInset={space.lg}>
      {items.map((item, index) => {
        const body = (
          <>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text role="callout">{item.description.trim()}</Text>
              <Text role="caption" tone="muted">
                {itemDetail(item)}
              </Text>
            </View>
            <Text role="callout" tone="lagoon" tabular style={{ flexShrink: 0 }}>
              {quantityLabel(item.quantity, item.unit)}
            </Text>
          </>
        );
        const layout = {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          minHeight: space.rowMinHeight,
          paddingVertical: 10,
          paddingStart: space.lg,
        } as const;
        return (
          <View key={item.key} testID={`gate-pass-item-${index}`} style={{ flexDirection: 'row', alignItems: 'center' }}>
            {onEdit ? (
              <PressableScale
                ref={(node: View | null) => {
                  if (node) rows.current.set(item.key, node);
                  else rows.current.delete(item.key);
                }}
                testID={`gate-pass-item-edit-${index}`}
                scaleTo={1}
                pressedOpacity={1}
                accessibilityRole="button"
                accessibilityLabel={itemSummary(item, index)}
                accessibilityHint="Opens the item to change it"
                onPress={() => onEdit(item, rows.current.get(item.key) ?? null)}
                style={({ pressed }) => [layout, { flex: 1, paddingEnd: onRemove ? 0 : space.lg }, pressed ? { backgroundColor: color.pressed } : null]}
              >
                {body}
              </PressableScale>
            ) : (
              <View accessible accessibilityRole="text" accessibilityLabel={itemSummary(item, index)} style={[layout, { flex: 1, paddingEnd: space.lg }]}>
                {body}
              </View>
            )}
            {onRemove ? (
              <PressableScale
                testID={`gate-pass-item-remove-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`Remove item ${index + 1}, ${item.description.trim()}`}
                onPress={() => onRemove(item)}
                style={{ width: space.hit, height: space.hit, alignItems: 'center', justifyContent: 'center', marginEnd: space.xs }}
              >
                <Icon name="x" size={20} color={color.muted} strokeWidth="strong" />
              </PressableScale>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}
