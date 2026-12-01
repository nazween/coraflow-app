import React from 'react';
import { View } from 'react-native';

import { Badge, Row, Text, useTheme } from '@/ui';

import { applicantCountLabel, jobSubtitle, type JobListItem } from '../schemas';
import { JobStatusPill } from './StatusPill';

export interface JobRowProps {
  job: JobListItem;
  onPress: () => void;
  testID?: string;
}

/**
 * One job in the list: the title, "department · location", a status pill (icon and word) and the applicant count (a badge,
 * or "No applicants" for none). The whole row is one button, read as
 * "Front Desk Agent, Front Office · Main building, Published, 3 applicants".
 */
export function JobRow({ job, onPress, testID = 'job-row' }: JobRowProps) {
  const { space } = useTheme();
  const subtitle = jobSubtitle(job);
  const state = job.is_expired ? 'Expired' : job.is_published ? 'Published' : 'Draft';
  const applicants = applicantCountLabel(job.applications_count);
  const title = job.title.trim() === '' ? 'Untitled job' : job.title;
  return (
    <Row
      testID={testID}
      icon="briefcase"
      iconTone="sky"
      title={title}
      subtitle={subtitle === '' ? undefined : subtitle}
      accessibilityLabel={[title, subtitle, state, applicants].filter((part) => part !== '').join(', ')}
      accessibilityHint="Opens the job"
      trailing={
        <View style={{ alignItems: 'flex-end', gap: space.xs }}>
          <JobStatusPill job={job} testID={`${testID}-status`} />
          {job.applications_count > 0 ? (
            <Badge count={job.applications_count} accessibilityLabel={applicants} testID={`${testID}-count`} />
          ) : (
            <Text role="caption" tone="muted" testID={`${testID}-count`}>
              No applicants
            </Text>
          )}
        </View>
      }
      onPress={onPress}
    />
  );
}
