import React from 'react';
import { View } from 'react-native';

import { personMeta, type Person } from '@/features/workflow';
import { Avatar, Text, useTheme } from '@/ui';

export interface PersonRowProps {
  /** What the person is to the task: "Assigned by", "Assigned to". */
  label: string;
  person: Person | null;
  testID?: string;
}

/**
 * A person of the task, in the style of the approval header: the picture (44 pt), a muted label, the name and the line
 * "department · position · staff ID". Several of these sit in one card; the card draws the lines between them.
 */
export function PersonRow({ label, person, testID }: PersonRowProps) {
  const { space } = useTheme();
  const name = person ? person.name || person.staff_id : 'Nobody';
  const meta = person ? personMeta(person) : '';
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${label}: ${name}${meta ? `, ${meta}` : ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingVertical: 10, paddingHorizontal: space.lg }}
    >
      {person ? <Avatar name={person.name} uri={person.avatar_url} size={44} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text role="caption" tone="muted">
          {label}
        </Text>
        <Text role="callout" tone="lagoon">
          {name}
        </Text>
        {meta ? (
          <Text role="caption" tone="muted">
            {meta}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
