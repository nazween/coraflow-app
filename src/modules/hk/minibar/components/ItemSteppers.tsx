import React from 'react';
import { View } from 'react-native';

import { Stepper, Text, haptic, useTheme } from '@/ui';

import { MAX_QUANTITY, type MinibarItem } from '../schemas';

export interface ItemSteppersProps {
  items: readonly MinibarItem[];
  /** Item key to quantity. An item without one shows 0. */
  quantities: Record<string, number>;
  /** Read only: the sheet is saved, a save is waiting, or the outcome needs no quantities. The numbers stay visible. */
  disabled: boolean;
  onCount: (key: string, value: number) => void;
  /** The start of the test ids: the group, then one per item (`${testID}-coca_cola`) and its stepper. */
  testID: string;
  /**
   * The sheet the steppers belong to, when a card shows two sets ("second refill"): it is part of each stepper's name, so a screen
   * reader tells "One more second refill Beer" from the locked "One more Beer" above it.
   */
  sheet?: string;
}

/**
 * The fifteen items of the Minibar, one `Stepper` each (0 to 20): the standard fill of a card, or its second refill. Each stepper is
 * named after its item ("One more Coca Cola"), with its sheet in front where a card has two ("One more second refill Beer"), and a
 * tap plays the selection haptic. While the sheet is read only the numbers stay and the buttons are off.
 */
export function ItemSteppers({ items, quantities, disabled, onCount, testID, sheet }: ItemSteppersProps) {
  const { space } = useTheme();
  const noun = sheet ? `${sheet} ` : '';
  return (
    <View testID={testID} style={{ gap: space.xs, paddingVertical: space.sm }}>
      {items.map((item) => (
        <View
          key={item.key}
          testID={`${testID}-${item.key}`}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: space.hit, paddingHorizontal: space.lg }}
        >
          <Text role="subhead" tone={disabled ? 'muted' : 'text'} style={{ flex: 1 }}>
            {item.label}
          </Text>
          <Stepper
            testID={`${testID}-step-${item.key}`}
            label={`${noun}${item.label}`}
            value={quantities[item.key] ?? 0}
            min={0}
            max={MAX_QUANTITY}
            disabled={disabled}
            onChange={(value) => {
              haptic('selection');
              onCount(item.key, value);
            }}
          />
        </View>
      ))}
    </View>
  );
}
