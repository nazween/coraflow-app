import React from 'react';

import { Pill, type IconName, type PillTone } from '@/ui';

import { APPLICANT_STATUS_LABELS, jobStateOf, type ApplicantStatus, type JobListItem, type JobState } from '../schemas';

interface PillSpec {
  label: string;
  icon: IconName;
  tone: PillTone;
}

/** A status is never colour alone: each state has its own icon and word. */
const JOB_PILLS: Record<JobState, PillSpec> = {
  published: { label: 'Published', icon: 'check-circle', tone: 'teal' },
  draft: { label: 'Draft', icon: 'pencil', tone: 'grey' },
  expired: { label: 'Expired', icon: 'clock', tone: 'coral' },
};

const APPLICANT_PILLS: Record<ApplicantStatus, PillSpec> = {
  pending: { label: APPLICANT_STATUS_LABELS.pending, icon: 'clock', tone: 'sky' },
  reviewed: { label: APPLICANT_STATUS_LABELS.reviewed, icon: 'eye', tone: 'lagoon' },
  shortlisted: { label: APPLICANT_STATUS_LABELS.shortlisted, icon: 'sparkle', tone: 'coral' },
  rejected: { label: APPLICANT_STATUS_LABELS.rejected, icon: 'x-circle', tone: 'danger' },
  hired: { label: APPLICANT_STATUS_LABELS.hired, icon: 'check-circle', tone: 'teal' },
};

export interface JobStatusPillProps {
  job: Pick<JobListItem, 'is_expired' | 'is_published'>;
  testID?: string;
}

/** Published, Draft or Expired, as the job list and the job screen show it. */
export function JobStatusPill({ job, testID = 'job-status' }: JobStatusPillProps) {
  const spec = JOB_PILLS[jobStateOf(job)];
  return <Pill testID={testID} label={spec.label} icon={spec.icon} tone={spec.tone} />;
}

export interface ApplicantStatusPillProps {
  status: ApplicantStatus;
  /** Shows a number after the word ("Pending 3"), for the counts on the job screen. */
  count?: number;
  testID?: string;
}

/** Pending, Reviewed, Shortlisted, Rejected or Hired. */
export function ApplicantStatusPill({ status, count, testID = 'applicant-status' }: ApplicantStatusPillProps) {
  const spec = APPLICANT_PILLS[status];
  const label = typeof count === 'number' ? `${spec.label} ${count}` : spec.label;
  return <Pill testID={testID} label={label} icon={spec.icon} tone={spec.tone} accessibilityLabel={label} />;
}
