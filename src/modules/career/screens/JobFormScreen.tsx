import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { EmptyState, ErrorState, ForbiddenState, NavBar, OfflineBanner, Screen, SkeletonRow, toast, type ErrorLike } from '@/ui';

import { createJob, updateJob } from '../api';
import { FormScroll } from '../components/FormScroll';
import { JobForm } from '../components/JobForm';
import { useJob, useJobOptions } from '../hooks';
import { careerKeys } from '../keys';
import { CAREER_HOME, refreshCareers, useGo, useGoBack, useReplace } from '../navigation';
import { useRetryKey } from '../retryKey';
import { buildJobBody, detailToJobFormValues, type JobFormValues } from '../schemas';

export interface JobFormScreenProps {
  /** `add_jobs.id` of the job to edit, from the route. Leave it out for a new job. */
  id?: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/**
 * `/m/career/new` and `/m/career/[id]/edit` (CAR-02, CAR-03): the job form. Only a person with `career.manage` gets it; the
 * server refuses anyone else. A new job starts as a draft (publishing is a separate step on the job screen) and opens on the
 * job screen once it is saved. An edit sends the whole form, as the website's does, and goes back to the job. Saving needs a
 * connection: offline the button is grey and says why. The one key of a form stays the same while the answer is lost, so a
 * second press never makes a second job.
 */
export function JobFormScreen({ id }: JobFormScreenProps) {
  const intent = id === undefined ? 'create' : 'edit';
  const client = useQueryClient();
  const goBack = useGoBack();
  const replace = useReplace();
  const go = useGo();
  const online = useIsOnline();
  const canManage = useCan('career.manage');
  const options = useJobOptions(canManage);
  const detail = useJob(id ?? '', canManage && id !== undefined, { alwaysRefetch: true });
  const retry = useRetryKey();

  // The form starts only from the job as the server answers it now. A cached copy (kept for up to a day, and shown at once
  // by the job screen) may be older than a change another HR user made on the website, and an edit sends the whole form,
  // so starting from it would quietly put the old values back. Until this screen's own read has come back, the skeleton
  // shows (offline too: saving needs a connection anyway).
  const fetchedNow = detail.isSuccess && detail.isFetchedAfterMount && !detail.isFetching;
  const current = useMemo(() => (detail.data && fetchedNow ? detailToJobFormValues(detail.data) : null), [detail.data, fetchedNow]);
  // Once set, the baseline stays fixed: a refresh that arrives while the person is typing (a change notice) must not move
  // it or overwrite what was typed.
  const [initial, setInitial] = useState<JobFormValues | null>(null);
  if (intent === 'edit' && initial === null && current !== null) setInitial(current);

  const title = intent === 'create' ? 'New job' : 'Edit job';
  const frame = (children: React.ReactNode) => (
    <Screen scroll="list" testID="career-form-screen" navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}>
      <FormScroll>
        {!online ? <OfflineBanner status="offline" /> : null}
        {children}
      </FormScroll>
    </Screen>
  );

  // A failed read of the job counts until the form has its baseline, even when an older copy is in the cache.
  const failure =
    intent === 'edit' && detail.isError && initial === null ? detail.error : options.isError && !options.data ? options.error : null;
  if (!canManage || statusOf(failure) === 403) return frame(<ForbiddenState testID="career-form-forbidden" />);
  if (statusOf(failure) === 404) {
    return frame(
      <EmptyState
        testID="career-form-not-found"
        title="We can't find that job"
        message="It may have been deleted."
        icon="briefcase"
        tone="sand"
        action={{ label: 'Back to jobs', onPress: () => go(CAREER_HOME) }}
      />,
    );
  }
  if (failure) {
    return frame(
      <ErrorState
        testID="career-form-error"
        title={intent === 'edit' ? "Couldn't load this job" : "Couldn't load the form"}
        error={failure as ErrorLike}
        onRetry={() => {
          if (detail.isError) void detail.refetch();
          if (options.isError) void options.refetch();
        }}
        retrying={detail.isRefetching || options.isRefetching}
      />,
    );
  }
  if (!options.data || (intent === 'edit' && initial === null)) {
    return frame(<SkeletonRow testID="career-form-skeleton" count={5} leading="none" lines={1} card />);
  }

  const submit = async (values: JobFormValues) => {
    const body = buildJobBody(values, intent);
    let saved: Awaited<ReturnType<typeof createJob>>;
    try {
      saved = id === undefined ? await createJob(body, retry.keyFor(body)) : await updateJob(id, body, retry.keyFor(body));
    } catch (error) {
      // A final refusal (a 422) must not be replayed for the next press; a lost answer keeps its key.
      retry.settle(error);
      throw error;
    }
    retry.done();
    client.setQueryData(careerKeys.detail(saved.id), { data: saved, meta: {} });
    refreshCareers(client, saved.id);
    if (intent === 'create') {
      toast({ message: 'Job created as a draft', tone: 'success' });
      replace(`/m/career/${saved.id}`);
    } else {
      toast({ message: 'Changes saved', tone: 'success' });
      goBack();
    }
  };

  return frame(
    <JobForm
      intent={intent}
      options={options.data}
      initialValues={initial ?? undefined}
      onSubmit={submit}
      disabled={!online}
    />,
  );
}
