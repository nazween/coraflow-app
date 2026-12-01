import React from 'react';
import { View } from 'react-native';

import { Row, Separator, useTheme } from '@/ui';

import { itemLabel, itemSubtitle, priceText } from '../format';
import type { MenuItem } from '../types';

/** Where a row sits in the grouped list, so the card's corners are rounded only at the ends. */
export type RowPosition = 'only' | 'first' | 'middle' | 'last';

export interface MenuRowProps {
  item: MenuItem;
  /** The currency code of the price list ("USD"). */
  currency: string;
  position: RowPosition;
}

/**
 * One article: its name, its unit and "#article number" under it, and the price at the right in equal-width digits, so every
 * price lines up in one column. It is a row of the kit with no `onPress`, so it is plain content: nothing opens and a screen
 * reader does not call it a button. It reads as one sentence ("Water 500 ml, bottle, article 1042, 2 dollars 50").
 *
 * The list is a FlashList, which draws one row at a time, so the grouped card of the kit is built here from a card-coloured
 * strip per row with a hairline above every row but the first.
 */
export const MenuRow = React.memo(function MenuRow({ item, currency, position }: MenuRowProps) {
  const { color, radius } = useTheme();
  const top = position === 'only' || position === 'first';
  const bottom = position === 'only' || position === 'last';
  const price = priceText(item, currency);

  return (
    <View
      style={{
        backgroundColor: color.card,
        borderTopLeftRadius: top ? radius.card : 0,
        borderTopRightRadius: top ? radius.card : 0,
        borderBottomLeftRadius: bottom ? radius.card : 0,
        borderBottomRightRadius: bottom ? radius.card : 0,
        overflow: 'hidden',
      }}
    >
      {top ? null : <Separator inset={16} />}
      <Row
        testID={`freedom-menu-row-${item.id}`}
        title={item.name}
        subtitle={itemSubtitle(item)}
        value={price === '' ? undefined : price}
        accessibilityRole="text"
        accessibilityLabel={itemLabel(item, currency)}
      />
    </View>
  );
});

/** Where row `index` of `count` sits. */
export function positionOf(index: number, count: number): RowPosition {
  if (count <= 1) return 'only';
  if (index === 0) return 'first';
  return index === count - 1 ? 'last' : 'middle';
}
