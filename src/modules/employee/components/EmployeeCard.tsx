import React from 'react';
import { View } from 'react-native';

import { Avatar, Card, Pill, PressableScale, Text, useTheme } from '@/ui';

import type { EmployeeListItem } from '../schemas';
import { isVerified, workLine } from './EmployeeRow';

export interface EmployeeCardProps {
  employee: EmployeeListItem;
  onPress?: () => void;
}

/**
 * One person as a card for the two-column layout (EMP-03): a large photo, the name, the position and department, and the
 * Verified or Unverified pill. It shows the same data as the row; the whole card is the button.
 */
export function EmployeeCard({ employee, onPress }: EmployeeCardProps) {
  const { space } = useTheme();
  const work = workLine(employee);
  const verified = isVerified(employee);
  return (
    <PressableScale
      testID={`employee-card-${employee.id}`}
      accessibilityRole="button"
      accessibilityLabel={[employee.name, work, verified ? 'Verified' : 'Unverified'].filter(Boolean).join(', ')}
      onPress={onPress}
      style={{ flex: 1 }}
    >
      <Card padded style={{ flex: 1 }}>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Avatar name={employee.name} uri={employee.avatar_url} size={76} />
          <Text role="callout" style={{ textAlign: 'center' }}>
            {employee.name}
          </Text>
          {work !== '' ? (
            <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
              {work}
            </Text>
          ) : null}
          {verified ? <Pill tone="teal" icon="check-circle" label="Verified" /> : <Pill tone="grey" icon="alert" label="Unverified" />}
        </View>
      </Card>
    </PressableScale>
  );
}
