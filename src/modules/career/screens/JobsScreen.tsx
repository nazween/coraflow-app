import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Group,
  Icon,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Segmented,
  Sheet,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { DEFAULT_JOB_FILTERS, type JobListFilters } from '../api';
import { JobRow } from '../components/JobRow';
import { useJobOptions, useJobs } from '../hooks';
import { useGo } from '../navigation';
import { JOB_FILTERS, JOB_FILTER_LABELS, type JobFilter } from '../schemas';

function isForbidden(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 403 || code === 'forbidden';
}

const FILTER_OPTIONS = JOB_FILTERS.map((value) => ({ value, label: JOB_FILTER_LABELS[value] }));

/** What an empty list says, for the filters in force. */
function emptyCopy(filters: JobListFilters, canManage: boolean): { title: string; message: string } {
  if (filters.department !== '') {
    return { title: 'No jobs match', message: 'Try another status or choose all departments.' };
  }
  switch (filters.status) {
    case 'published':
      return { title: 'No published jobs', message: 'Jobs you publish to the staff feed appear here.' };
    case 'draft':
      return { title: 'No draft jobs', message: 'Jobs you create but have not published appear here.' };
    case 'expired':
      return { title: 'No expired jobs', message: 'Jobs whose expiry date has passed appear here.' };
    default:
      return {
        title: 'No jobs yet',
        message: canManage ? 'Tap + to create the first job.' : 'Jobs that HR creates appear here.',
      };
  }
}

/**
 * `/m/career`: the jobs of the resort (CAR-01). A person who may open the module (`career.access`) sees the list, a segmented
 * filter (All, Published, Draft, Expired) and a department chip; "Load more" reads the next page of 15. Only a person with
 * `career.manage` gets the + button. A 403 from the server shows the "no access" card.
 */
export function JobsScreen() {
  const canRead = useCan('career.access');
  if (!canRead) {
    return (
      <Screen testID="career-entry" navBar={<NavBar title="Careers" largeTitle />}>
        <ForbiddenState testID="career-forbidden" />
      </Screen>
    );
  }
  return <JobList />;
}

function JobList() {
  const { space } = useTheme();
  const go = useGo();
  const online = useIsOnline();
  const canManage = useCan('career.manage');

  const [status, setStatus] = useState<JobFilter>(DEFAULT_JOB_FILTERS.status);
  const [department, setDepartment] = useState(DEFAULT_JOB_FILTERS.department);
  const [departmentSheet, setDepartmentSheet] = useState(false);
  const departmentChip = useRef<View>(null);

  const filters = useMemo<JobListFilters>(() => ({ status, department }), [status, department]);
  const options = useJobOptions();
  const query = useJobs(filters);

  const items = query.data?.items;
  const total = query.data?.pages[0]?.meta.total;
  const forbidden = query.data === undefined && query.isError && isForbidden(query.error);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = query;

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner status="offline" /> : null}
      <Segmented
        testID="career-status-filter"
        accessibilityLabel="Show jobs that are"
        options={FILTER_OPTIONS}
        value={status}
        onChange={(next) => setStatus(next as JobFilter)}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Chip
          ref={departmentChip}
          testID="career-department-chip"
          label={department === '' ? 'Department' : department}
          icon="building"
          selected={department !== ''}
          onPress={() => setDepartmentSheet(true)}
          accessibilityHint="Choose a department to show"
        />
        {typeof total === 'number' ? (
          <Text role="caption" tone="muted" testID="career-total" accessibilityLiveRegion="polite">
            {total === 1 ? '1 job' : `${total} jobs`}
          </Text>
        ) : null}
      </View>
    </View>
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = <ForbiddenState testID="career-forbidden" />;
  } else if (query.data === undefined && query.isError) {
    body = (
      <ErrorState
        testID="career-list-error"
        title="Couldn't load jobs"
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined) {
    body = <SkeletonRow testID="career-list-skeleton" count={5} leading="square" card />;
  } else if (items && items.length === 0) {
    const copy = emptyCopy(filters, canManage);
    body = (
      <EmptyState
        testID="career-list-empty"
        title={copy.title}
        message={copy.message}
        icon="briefcase"
        tone="sand"
        action={canManage && status === 'all' && department === '' ? { label: 'New job', onPress: () => go('/m/career/new') } : undefined}
      />
    );
  } else {
    body = (
      <View style={{ gap: space.md }}>
        <Card separatorInset={64}>
          {(items ?? []).map((job) => (
            <JobRow key={job.id} testID={`job-row-${job.id}`} job={job} onPress={() => go(`/m/career/${job.id}`)} />
          ))}
        </Card>
        {isFetchNextPageError ? (
          <Text role="caption" tone="muted" testID="career-list-more-error" style={{ textAlign: 'center' }}>
            Couldn&apos;t load more jobs.
          </Text>
        ) : null}
        {hasNextPage ? (
          <Button
            testID="career-load-more"
            variant="secondary"
            label={isFetchNextPageError ? 'Try again' : 'Load more'}
            accessibilityHint="Shows the next jobs"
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
    <Screen
      testID="career-list-screen"
      onRefresh={() => refetch()}
      navBar={
        <NavBar
          title="Careers"
          largeTitle
          trailing={canManage ? <GlassButton testID="career-new" icon="plus" accessibilityLabel="New job" onPress={() => go('/m/career/new')} /> : undefined}
        />
      }
    >
      <Group>
        {header}
        {body}
      </Group>

      <Sheet
        visible={departmentSheet}
        onClose={() => setDepartmentSheet(false)}
        title="Department"
        opener={departmentChip}
        detents={['fit', 'large']}
      >
        <DepartmentChoices
          departments={options.data?.departments ?? []}
          loading={options.isPending}
          selected={department}
          onPick={(next) => {
            setDepartment(next);
            setDepartmentSheet(false);
          }}
        />
      </Sheet>
    </Screen>
  );
}

interface DepartmentChoicesProps {
  departments: readonly string[];
  loading: boolean;
  selected: string;
  onPick: (department: string) => void;
}

function DepartmentChoices({ departments, loading, selected, onPick }: DepartmentChoicesProps) {
  const { color } = useTheme();
  if (loading && departments.length === 0) return <SkeletonRow count={4} leading="none" lines={1} card />;
  const tick = (value: string) => (selected === value ? <Icon name="check" size={22} color={color.skyInk} /> : undefined);
  return (
    <Card separatorInset={16}>
      <Row
        title="All departments"
        chevron={false}
        trailing={tick('')}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected === '' }}
        onPress={() => onPick('')}
      />
      {departments.map((name) => (
        <Row
          key={name}
          title={name}
          chevron={false}
          trailing={tick(name)}
          accessibilityRole="radio"
          accessibilityState={{ checked: selected === name }}
          onPress={() => onPick(name)}
        />
      ))}
    </Card>
  );
}
