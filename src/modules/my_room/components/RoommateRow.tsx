import React from 'react';
import { useWindowDimensions, View } from 'react-native';

import { Avatar, Pill, Row, useTheme } from '@/ui';

import { CAPTAIN_WORD, EXTERNAL_WORD, YOU_WORD, roommateLabel } from '../format';
import type { Roommate } from '../types';

import { CAPTAIN_ICON } from './CaptainRow';

export interface RoommateRowProps {
  mate: Roommate;
  /** Where the row sits in the server's order (the list key, and the test id). */
  index: number;
}

/**
 * The most of the window's width the marks may take. At the usual text size they need less; as the text grows, "You" and
 * "Captain" together pass it and go under one another, so the name keeps its share of the row.
 */
const MARKS_MAX_SHARE = 0.45;

/**
 * One person in the room: their initials (the portal sends no picture), the name, the department under it, and the marks as
 * badges of an icon and a word: "You" for the person themselves, "Captain" for this week's captain, "External" for a guest
 * without a portal account. A guest has no department, so no second line is drawn. The row is plain content (nothing opens) and
 * reads as one sentence: "Test Person 0002, you, Laundry, captain".
 *
 * "You" and "Captain" are the plain label of the kit (lagoon) and "External" its neutral one: a mark here is a fact about a
 * person, never a warning, so none of them takes coral.
 */
export const RoommateRow = React.memo(function RoommateRow({ mate, index }: RoommateRowProps) {
  const { space } = useTheme();
  const { width } = useWindowDimensions();
  const marks = (
    // The kit's Row keeps its trailing part as wide as its content and never squeezes it, so the wrap needs a bound of its own.
    <View
      testID={`my-room-mate-${index}-marks`}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: space.xs,
        maxWidth: Math.round(width * MARKS_MAX_SHARE),
      }}
    >
      {mate.isMe ? <Pill tone="lagoon" icon="me" label={YOU_WORD} /> : null}
      {mate.isCaptain ? <Pill tone="lagoon" icon={CAPTAIN_ICON} label={CAPTAIN_WORD} /> : null}
      {mate.isGuest ? <Pill tone="grey" icon="people" label={EXTERNAL_WORD} /> : null}
    </View>
  );

  return (
    <Row
      testID={`my-room-mate-${index}`}
      leading={<Avatar name={mate.name} />}
      title={mate.name}
      subtitle={mate.department ?? undefined}
      trailing={marks}
      accessibilityLabel={roommateLabel(mate)}
      chevron={false}
    />
  );
});
