import React from 'react';

import { Card, Row } from '@/ui';

import { useHodBirthdays } from '../hooks';
import { BIRTHDAYS_EMPTY_TITLE } from '../schemas';
import { BirthdayRow } from './BirthdayRow';

/** How many people the card on the list shows; the screen it opens shows them all. */
export const BIRTHDAYS_CARD_COUNT = 3;

/** Every row of the card opens the birthdays screen, not the person, and a screen reader says so. */
const OPEN_HINT = 'Opens all upcoming birthdays';

export interface BirthdaysCardProps {
  /** Opens the birthdays screen. Every row of the card does the same: the card is one button. */
  onOpen: () => void;
}

/**
 * The "Birthdays" card at the top of the head of department's list: the next three birthdays of the department (photo, name and
 * date) under a heading row. Pressing any row opens the birthdays screen. It never blocks the list: while it loads it says so, when
 * nothing is coming up it says that, and when the call failed it still opens the screen, which has the "Try again".
 */
export function BirthdaysCard({ onOpen }: BirthdaysCardProps) {
  const query = useHodBirthdays();
  const next = (query.data ?? []).slice(0, BIRTHDAYS_CARD_COUNT);

  let subtitle: string | undefined;
  if (query.data === undefined) subtitle = query.isError ? "Couldn't load birthdays" : 'Looking for birthdays';
  else if (next.length === 0) subtitle = BIRTHDAYS_EMPTY_TITLE;

  return (
    <Card testID="hod-birthdays-card" separatorInset={72}>
      <Row
        testID="hod-birthdays-open"
        icon="sparkle"
        title="Birthdays"
        subtitle={subtitle}
        onPress={onOpen}
        accessibilityLabel={subtitle ? `Birthdays, ${subtitle}` : 'Birthdays'}
        accessibilityHint={OPEN_HINT}
      />
      {next.map((birthday) => (
        <BirthdayRow
          key={birthday.id}
          birthday={birthday}
          variant="compact"
          chevron={false}
          onPress={onOpen}
          accessibilityHint={OPEN_HINT}
        />
      ))}
    </Card>
  );
}
