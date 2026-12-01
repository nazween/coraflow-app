import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { Avatar, Card, EmptyState, Row, useTheme } from '@/ui';

import type { Person } from './types';

/** A row with a 44 pt picture draws its line from 72 pt: 16 of padding, the 44 pt Avatar and a 12 pt gap. */
const SEPARATOR_INSET = 72;

export interface ParticipantListProps {
  people: readonly Person[];
  /** What sits at the end of each row: a role pill, a "Remove" button, a status. */
  renderTrailing?: (person: Person) => React.ReactNode;
  /** The second line of a row. Default: "department · position" (the staff ID is spoken, not shown, to keep the row short). */
  subtitleFor?: (person: Person) => string | undefined;
  /** Makes each row a button. */
  onPressPerson?: (person: Person) => void;
  /** Shown instead of the card when `people` is empty. Leave it out to draw nothing. */
  empty?: { title: string; message?: string };
  /** Margins and width. The card is 16 pt in from the sides unless this says otherwise. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function keyOf(person: Person, index: number): string {
  return person.staff_id !== '' ? person.staff_id : `${person.id ?? 'guest'}-${index}`;
}

function defaultSubtitle(person: Person): string | undefined {
  const line = [person.department, person.position].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join(' · ');
  return line === '' ? undefined : line;
}

/**
 * The people on a trip, an event or a task: a card of rows with the person's picture, their name, their department and
 * an optional trailing part. A screen reader hears the name, the line under it and the staff ID.
 */
export function ParticipantList({
  people,
  renderTrailing,
  subtitleFor = defaultSubtitle,
  onPressPerson,
  empty,
  style,
  testID = 'participant-list',
}: ParticipantListProps) {
  const { space } = useTheme();
  const placement = [{ marginHorizontal: space.gutter }, style];

  if (people.length === 0) {
    return empty ? <EmptyState icon="people" tone="fill" title={empty.title} message={empty.message} style={placement} testID={`${testID}-empty`} /> : null;
  }

  return (
    <Card style={placement} testID={testID}>
      {people.map((person, index) => (
        <Row
          key={keyOf(person, index)}
          testID={`${testID}-row`}
          separatorInset={SEPARATOR_INSET}
          leading={<Avatar name={person.name} uri={person.avatar_url} size={44} />}
          title={person.name}
          subtitle={subtitleFor(person)}
          trailing={renderTrailing?.(person)}
          chevron={onPressPerson ? undefined : false}
          onPress={onPressPerson ? () => onPressPerson(person) : undefined}
          accessibilityLabel={[person.name, subtitleFor(person), person.staff_id].filter(Boolean).join(', ')}
        />
      ))}
    </Card>
  );
}

