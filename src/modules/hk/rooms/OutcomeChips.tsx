import React from 'react';
import { View } from 'react-native';

import { Chip, useTheme } from '@/ui';

import type { FlagKey } from '../schemas';
import { OUTCOME_CHIPS } from './status';

export interface OutcomeChipsProps {
  /** The picked outcome, or null. One at a time. */
  value: FlagKey | null;
  /** A chip was tapped: the new outcome, or null when the picked one was tapped again (only Refused can be taken back). */
  onChange: (value: FlagKey | null) => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * The outcome chips of a card: Do not disturb, Double lock, Service refused, Refused. One at a time, so a screen reader hears a radio
 * group of radio buttons ("Do not disturb, radio button, selected"), each with its own icon and its word and the selection haptic of the
 * chip itself. They wrap onto as many lines as the text size needs.
 *
 * The first three finish the visit at once (the server completes it and the card locks), so once one is picked the group is read only.
 * Refused (the guest refuses the service but may ask for some towels or items) leaves the card open, so tapping it again takes it back:
 * the one place where a picked radio can be tapped to clear it, which is why the group is drawn here and not with `ChipGroup`.
 */
export function OutcomeChips({ value, onChange, disabled = false, testID = 'hk-outcomes' }: OutcomeChipsProps) {
  const { space } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel="Outcome"
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}
    >
      {OUTCOME_CHIPS.map((chip) => {
        const selected = value === chip.key;
        return (
          <Chip
            key={chip.key}
            testID={`${testID}-${chip.key}`}
            label={chip.label}
            icon={chip.icon}
            selectionRole="radio"
            selected={selected}
            disabled={disabled}
            onPress={() => {
              if (!selected) onChange(chip.key);
              else if (chip.key === 'refused_items') onChange(null);
            }}
          />
        );
      })}
    </View>
  );
}
