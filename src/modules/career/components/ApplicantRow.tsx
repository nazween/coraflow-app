import React from 'react';

import { formatDate } from '@/lib/format';
import { Avatar, Row } from '@/ui';

import { APPLICANT_STATUS_LABELS, type Applicant } from '../schemas';
import { ApplicantStatusPill } from './StatusPill';

export interface ApplicantRowProps {
  applicant: Applicant;
  onPress: () => void;
  testID?: string;
}

/** "Applied 20 Nov 2026", or "Date not recorded" for an application with no date. */
export function appliedLine(appliedAt: string | null): string {
  const date = formatDate(appliedAt);
  return date === '' ? 'Date not recorded' : `Applied ${date}`;
}

/**
 * One applicant in the list: the name, the date applied and the status pill (icon and word). Put it in a `Card`. The row
 * shows no e-mail, phone number or address: those are on the applicant's own screen.
 */
export function ApplicantRow({ applicant, onPress, testID = `applicant-row-${applicant.id}` }: ApplicantRowProps) {
  const name = applicant.name.trim() === '' ? 'No name given' : applicant.name;
  const applied = appliedLine(applicant.applied_at);
  return (
    <Row
      testID={testID}
      leading={<Avatar name={applicant.name} size={44} />}
      title={name}
      subtitle={applied}
      trailing={<ApplicantStatusPill status={applicant.status} testID={`${testID}-status`} />}
      separatorInset={72}
      onPress={onPress}
      accessibilityLabel={`${name}, ${applied}, ${APPLICANT_STATUS_LABELS[applicant.status]}`}
      accessibilityHint="Opens the application"
    />
  );
}
