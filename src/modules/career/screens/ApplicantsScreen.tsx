import React, { useState } from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  ChipGroup,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  SkeletonRow,
  Text,
  useTheme,
  type ChipOption,
  type ErrorLike,
} from '@/ui';

import { ApplicantRow } from '../components/ApplicantRow';
import { useApplicants, useJob } from '../hooks';
import { useGo, useGoBack } from '../navigation';
import { APPLICANT_STATUSES, APPLICANT_STATUS_LABELS, type ApplicantStatus } from '../schemas';

export interface ApplicantsScreenProps {
  /** `add_jobs.id`, from the route. */
  jobId: string;
}

type StatusFilter = 'all' | ApplicantStatus;

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

function emptyCopy(status: StatusFilter): { title: string; message: string } {
  if (status === 'all') {
    return { title: 'No applicants yet', message: 'People who apply on the careers page appear here.' };
  }
  return {
    title: `No ${APPLICANT_STATUS_LABELS[status].toLowerCase()} applicants`,
    message: 'Change an applicant\'s status and it moves here.',
  };
}

/**
 * `/m/career/[id]/applicants` (CAR-07): one job's applicants, newest first, with a chip per status (and how many each holds, from
 * the job). Each row shows the name, the date applied and the status pill; "Load more" reads the next page. No e-mail, phone
 * number or address is shown here, and none is stored on the phone's disk.
 */
export function ApplicantsScreen({ jobId }: ApplicantsScreenProps) {
  const { space } = useTheme();
  const go = useGo();
  const goBack = useGoBack(`/m/career/${jobId}`);
  const online = useIsOnline();
  const canRead = useCan('career.access');
  const [status, setStatus] = useState<StatusFilter>('all');

  const job = useJob(jobId, canRead);
  const query = useApplicants(jobId, status, canRead);
  const items = query.data?.items;
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = query;

  const counts = job.data?.applicants_by_status;
  const options: ChipOption[] = [
    { value: 'all', label: 'All', count: job.data?.applications_count },
    ...APPLICANT_STATUSES.map((value) => ({ value, label: APPLICANT_STATUS_LABELS[value], count: counts?.[value] })),
  ];

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };
  const navBar = <NavBar title="Applicants" largeTitle subtitle={job.data?.title} leading={back} />;

  if (!canRead) {
    return (
      <Screen testID="career-applicants-screen" navBar={navBar}>
        <ForbiddenState testID="career-applicants-forbidden" />
      </Screen>
    );
  }

  const failure = statusOf(query.error);
  let body: React.ReactNode;
  if (query.data === undefined && query.isError) {
    if (failure === 403) body = <ForbiddenState testID="career-applicants-forbidden" />;
    else if (failure === 404) {
      body = (
        <EmptyState
          testID="career-applicants-not-found"
          title="We can't find that job"
          message="It may have been deleted."
          icon="briefcase"
          tone="sand"
          action={{ label: 'Back to jobs', onPress: () => go('/m/career') }}
        />
      );
    } else {
      body = (
        <ErrorState
          testID="career-applicants-error"
          title="Couldn't load applicants"
          error={query.error as ErrorLike}
          onRetry={() => void refetch()}
          retrying={query.isRefetching}
        />
      );
    }
  } else if (query.data === undefined) {
    body = <SkeletonRow testID="career-applicants-skeleton" count={5} leading="circle" card />;
  } else if (items && items.length === 0) {
    const copy = emptyCopy(status);
    body = <EmptyState testID="career-applicants-empty" title={copy.title} message={copy.message} icon="people" tone="sand" />;
  } else {
    body = (
      <View style={{ gap: space.md }}>
        <Card separatorInset={72}>
          {(items ?? []).map((applicant) => (
            <ApplicantRow
              key={applicant.id}
              applicant={applicant}
              onPress={() => go(`/m/career/${jobId}/applicants/${applicant.id}`)}
            />
          ))}
        </Card>
        {isFetchNextPageError ? (
          <Text role="caption" tone="muted" testID="career-applicants-more-error" style={{ textAlign: 'center' }}>
            Couldn&apos;t load more applicants.
          </Text>
        ) : null}
        {hasNextPage ? (
          <Button
            testID="career-applicants-load-more"
            variant="secondary"
            label={isFetchNextPageError ? 'Try again' : 'Load more'}
            accessibilityHint="Shows the next applicants"
            loading={isFetchingNextPage}
            loadingLabel="Loading"
            onPress={() => void fetchNextPage()}
            block
          />
        ) : null}
      </View>
    );
  }

  return (
    <Screen testID="career-applicants-screen" onRefresh={() => Promise.all([refetch(), job.refetch()])} navBar={navBar}>
      <Group>
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {!online ? <OfflineBanner status="offline" /> : null}
          <ChipGroup
            testID="career-applicants-filter"
            accessibilityLabel="Show applicants who are"
            options={options}
            value={status}
            onChange={(next) => setStatus(next as StatusFilter)}
          />
        </View>
        {body}
      </Group>
    </Screen>
  );
}
