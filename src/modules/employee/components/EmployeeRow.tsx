import React from 'react';

import { Avatar, Pill, Row } from '@/ui';

import type { EmployeeListItem } from '../schemas';

export interface EmployeeRowProps {
  employee: EmployeeListItem;
  onPress?: () => void;
}

/** "Position · Department", whichever parts the person has. */
export function workLine(employee: Pick<EmployeeListItem, 'position' | 'department'>): string {
  return [employee.position, employee.department].filter((part): part is string => !!part && part.trim() !== '').join(' · ');
}

/** Verified means the person has verified their email or their phone number (the website's own filter). */
export function isVerified(employee: Pick<EmployeeListItem, 'email_verified' | 'phone_verified'>): boolean {
  return employee.email_verified || employee.phone_verified;
}

/**
 * One person in a list: photo, name, "position · department" and a pill that says Verified or Unverified (an icon and a
 * word, never colour alone). Put it in a `Card`. The HOD list of D-APP-02 uses it too.
 */
export function EmployeeRow({ employee, onPress }: EmployeeRowProps) {
  const work = workLine(employee);
  const verified = isVerified(employee);
  return (
    <Row
      testID={`employee-row-${employee.id}`}
      leading={<Avatar name={employee.name} uri={employee.avatar_url} size={44} />}
      title={employee.name}
      subtitle={work === '' ? undefined : work}
      trailing={
        verified ? <Pill tone="teal" icon="check-circle" label="Verified" /> : <Pill tone="grey" icon="alert" label="Unverified" />
      }
      separatorInset={72}
      onPress={onPress}
      accessibilityLabel={[employee.name, work, verified ? 'Verified' : 'Unverified'].filter(Boolean).join(', ')}
    />
  );
}
