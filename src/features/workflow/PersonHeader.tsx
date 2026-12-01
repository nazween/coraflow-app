import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Avatar, Text, useTheme } from '@/ui';

import { StatusPill, type StatusPillProps } from './StatusPill';
import type { Person } from './types';

/** The mockup's ".ap-person h4": the name is 26 pt in the display face (the `title` role is 28). */
const NAME_SIZE = 26;
const NAME_LINE = 30;
/** ".ap-person": 14 pt between the picture and the words, 20 pt at the sides, 18 pt below. */
const GAP = 14;
const PAD_X = 20;
const PAD_BOTTOM = 18;
/** The "department · position · ID" line sits 3 pt under the name. */
const META_GAP = 3;

export interface PersonHeaderProps {
  person: Person;
  /** The record's status under the words. */
  status?: StatusPillProps;
  /** Where the header sits. It has its own 20 pt side padding and 18 pt below. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** "department · position · staff ID", leaving out what is not there. */
export function personMeta(person: Pick<Person, 'department' | 'position' | 'staff_id'>): string {
  return [person.department, person.position, person.staff_id]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' · ');
}

/**
 * The top of an approval's detail: the person's picture (64 pt), their name in the display face at 26 pt, the line
 * "department · position · staff ID" and the status pill. The name is a header for a screen reader. Text wraps and the
 * header grows with the text size.
 */
export function PersonHeader({ person, status, style, testID = 'person-header' }: PersonHeaderProps) {
  const { space } = useTheme();
  const meta = personMeta(person);

  return (
    <View
      testID={testID}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: GAP, paddingHorizontal: PAD_X, paddingBottom: PAD_BOTTOM }, style]}
    >
      <Avatar name={person.name} uri={person.avatar_url} size={64} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text role="title" tone="lagoon" accessibilityRole="header" style={{ fontSize: NAME_SIZE, lineHeight: NAME_LINE }}>
          {person.name}
        </Text>
        {meta ? (
          <Text role="caption" tone="muted" style={{ marginTop: META_GAP }}>
            {meta}
          </Text>
        ) : null}
        {status ? <StatusPill {...status} style={[{ alignSelf: 'flex-start', marginTop: space.sm }, status.style]} /> : null}
      </View>
    </View>
  );
}
