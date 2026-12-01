import React from 'react';

import { Avatar, Row } from '@/ui';

import { birthdayDateText, birthdayDetailText, type Birthday } from '../schemas';

export interface BirthdayRowProps {
  birthday: Birthday;
  /** `full` (the birthdays screen): the position and "turns 31" above the date. `compact` (the card on the list): the date only. */
  variant?: 'full' | 'compact';
  onPress?: () => void;
  /** The chevron at the end. Default: on when the row can be pressed. */
  chevron?: boolean;
  /** Tells a screen reader where the row leads, when that is not the person (the card's rows open the birthdays screen). */
  accessibilityHint?: string;
}

/**
 * One birthday: the photo, the name, then "Position · turns 31" (when there is a position or an age) and the date with the days
 * left, "12 December · in 5 days". The age is the one the person turns, and is left out when the server could not read the year.
 */
export function BirthdayRow({ birthday, variant = 'full', onPress, chevron, accessibilityHint }: BirthdayRowProps) {
  const date = birthdayDateText(birthday);
  const detail = variant === 'full' ? birthdayDetailText(birthday) : '';
  return (
    <Row
      testID={`birthday-row-${birthday.id}`}
      leading={<Avatar name={birthday.name} uri={birthday.avatar_url} size={44} />}
      title={birthday.name}
      subtitle={detail === '' ? date : `${detail}\n${date}`}
      chevron={chevron}
      separatorInset={72}
      onPress={onPress}
      accessibilityLabel={[birthday.name, detail, date].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
    />
  );
}
