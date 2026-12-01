import React from 'react';
import { View } from 'react-native';

import { Card, Skeleton, Text } from '@/ui';

import type { Profile } from '../api';
import { birthdayText, joinedText, showsRoleRow } from './format';

export interface Fact {
  id: string;
  label: string;
  /** What the row reads. Empty when the record has nothing. */
  value: string;
  /** The word shown, muted, for a value that is not there ("Not set"). */
  empty: string;
}

/**
 * The rows of PERSONAL DETAILS, in the order of the mockup and the website: Employee ID, Department, Position, Role (left out for
 * an Employee), Joined and Birthday (day and month only). A value the record does not have reads "Not set".
 */
export function factsOf(profile: Profile, now: number = Date.now()): Fact[] {
  const { user } = profile;
  const facts: Fact[] = [
    { id: 'id', label: 'Employee ID', value: user.staffId, empty: 'Not set' },
    { id: 'department', label: 'Department', value: user.department ?? '', empty: 'Not set' },
    { id: 'position', label: 'Position', value: user.position ?? '', empty: 'Not set' },
  ];
  if (showsRoleRow(user.role)) facts.push({ id: 'role', label: 'Role', value: user.roleLabel ?? user.role ?? '', empty: 'Not set' });
  facts.push(
    { id: 'joined', label: 'Joined', value: joinedText(user.joinDate, now), empty: 'Not set' },
    { id: 'birthday', label: 'Birthday', value: birthdayText(user.birthday), empty: 'Not set' },
  );
  return facts;
}

/** The facts as the card draws them. The first column is the key, 104 pt wide; both columns wrap and grow with the text size. */
function FactRow({ label, value, empty }: Omit<Fact, 'id'> & { separatorInset?: number }) {
  const known = value !== '';
  return (
    <View
      testID={`fact-${label.toLowerCase().replace(/\s+/g, '-')}`}
      accessible
      accessibilityLabel={`${label}, ${known ? value : empty}`}
      style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10, paddingBottom: 10, paddingStart: 16, paddingEnd: 14 }}
    >
      <Text role="subhead" tone="muted" style={{ width: 104, flexShrink: 0 }}>
        {label}
      </Text>
      <Text role="subhead" tone={known ? 'text' : 'muted'} style={{ flex: 1, minWidth: 0 }}>
        {known ? value : empty}
      </Text>
    </View>
  );
}

/**
 * PERSONAL DETAILS (mockup phone 13): plain read-only rows, no greyed-out fields. The note under the card says who can correct them;
 * the screen puts it in the group's footer.
 */
export function FactsCard({ profile, now }: { profile: Profile; now?: number }) {
  return (
    <Card testID="facts-card">
      {factsOf(profile, now).map((fact) => (
        <FactRow key={fact.id} label={fact.label} value={fact.value} empty={fact.empty} separatorInset={16} />
      ))}
    </Card>
  );
}

/** The line under PERSONAL DETAILS. */
export const FACTS_NOTE = 'These come from HR records. Ask HR if something is wrong.';

/** One loading row of PERSONAL DETAILS. The prop is read by the Card, which starts the line above the row there. */
function FactSkeletonRow(_props: { separatorInset?: number }) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
      style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingStart: 16, paddingEnd: 14 }}
    >
      <Skeleton width={96} height={14} />
      <Skeleton width={120} height={14} />
    </View>
  );
}

/** PERSONAL DETAILS while the profile loads: the six rows of a person with a role, at their real height. */
export function FactsCardSkeleton() {
  return (
    <Card testID="facts-skeleton">
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <FactSkeletonRow key={index} separatorInset={16} />
      ))}
    </Card>
  );
}
