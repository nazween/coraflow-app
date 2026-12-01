import React from 'react';
import { View } from 'react-native';

import { Chip, useTheme } from '@/ui';

import { OUTCOME_CHIPS } from '../board';
import type { SaveOutcome } from '../schemas';

export interface OutcomeChipsProps {
  /** The outcome a save will store. Refill is the standard fill. */
  value: SaveOutcome;
  onChange: (value: SaveOutcome) => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * The outcome chips of a Minibar card: Refill, Items already there, Do not disturb, Double lock, Refused. One at a time, so a screen
 * reader hears a radio group of radio buttons. They wrap onto as many lines as the text size needs.
 *
 * Unlike the website, where an outcome button saves at once and locks the card, a chip only chooses: Save saves, so a slip of the
 * finger cannot lock a card.
 */
export function OutcomeChips({ value, onChange, disabled = false, testID = 'hk-minibar-outcomes' }: OutcomeChipsProps) {
  const { space } = useTheme();
  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel="Outcome" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {OUTCOME_CHIPS.map((chip) => (
        <Chip
          key={chip.key}
          testID={`${testID}-${chip.key}`}
          label={chip.label}
          icon={chip.icon}
          selectionRole="radio"
          selected={value === chip.key}
          disabled={disabled}
          onPress={() => {
            if (value !== chip.key) onChange(chip.key);
          }}
        />
      ))}
    </View>
  );
}
