import React from 'react';
import { View } from 'react-native';

import { Avatar, CheckboxMark, Pill, Row, useTheme } from '@/ui';

import { flagsOn, permissionsCount, workLine, type Person } from '../schemas';

export interface PersonRowProps {
  person: Person;
  /** Select mode: the row shows a checkbox and a tap picks or un-picks the person instead of opening them. */
  selecting?: boolean;
  selected?: boolean;
  /** A tap: open the person, or (in select mode) pick or un-pick them. */
  onPress: () => void;
  /** A long press starts select mode with this person picked. */
  onLongPress?: () => void;
  testID?: string;
}

/**
 * One person of the list: avatar, name, "role · department" under it, and on the right the number of permissions that are
 * on. In select mode a checkbox comes before the avatar and the whole row is one checkbox. At least 58 pt high; the words wrap
 * instead of being cut.
 */
export function PersonRow({ person, selecting = false, selected = false, onPress, onLongPress, testID = `person-row-${person.id}` }: PersonRowProps) {
  const { space } = useTheme();
  const on = flagsOn(person);
  const line = workLine(person);
  const label = [person.name, line, `${permissionsCount(on)} on`].filter((part) => part !== '').join(', ');

  return (
    <Row
      testID={testID}
      title={person.name}
      subtitle={line === '' ? undefined : line}
      leading={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          {selecting ? <CheckboxMark checked={selected} /> : null}
          <Avatar name={person.name} uri={person.avatar_url} />
        </View>
      }
      trailing={<Pill tone={on > 0 ? 'teal' : 'grey'} icon="key" label={`${on} on`} accessibilityLabel={`${permissionsCount(on)} on`} testID={`${testID}-count`} />}
      chevron={!selecting}
      accessibilityRole={selecting ? 'checkbox' : 'button'}
      accessibilityState={selecting ? { checked: selected } : undefined}
      accessibilityLabel={label}
      accessibilityHint={selecting ? undefined : 'Opens their permissions. Press and hold to select.'}
      onPress={onPress}
      onLongPress={selecting ? undefined : onLongPress}
    />
  );
}
