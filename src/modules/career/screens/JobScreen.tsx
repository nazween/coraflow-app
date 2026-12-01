import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  ACTION_BAR_BOTTOM,
  ActionSheet,
  Card,
  EmptyState,
  ErrorState,
  FloatingActionBar,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { deleteJob, publishConflict, publishJob, unpublishJob } from '../api';
import { PublicLink } from '../components/PublicLink';
import { ApplicantStatusPill, JobStatusPill } from '../components/StatusPill';
import { useJob } from '../hooks';
import { careerKeys } from '../keys';
import { CAREER_HOME, refreshCareers, useGo, useGoBack } from '../navigation';
import { useRetryKey } from '../retryKey';
import { APPLICANT_STATUSES, applicantCountLabel, jobSubtitle, payLine, type JobDetail } from '../schemas';

/** A button of the floating bar is 54 pt with 8 pt around it. */
const ACTION_BAR_HEIGHT = 70;

export interface JobScreenProps {
  /** `add_jobs.id`, from the route. */
  id: string;
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/** A value for a row: the text, or a dash when the job has none. */
function orDash(value: string | null | undefined): string {
  return value && value.trim() !== '' ? value : '–';
}

function dateOrDash(value: string | null): string {
  return formatDate(value) || '–';
}

type Busy = 'publish' | 'delete' | null;

/**
 * One job (CAR-03 to CAR-06): the facts, the public link with Copy and Share, the applicants (counts per status and a row to
 * the list), and the text of the posting. A person with `career.manage` also gets the floating bar (Applicants and Publish or
 * Unpublish, both after a confirmation) and a "•••" menu with Edit and Delete. Every write needs a connection. A publish that finds
 * the job already published (a 409 with `reason: already_published`, or `not_published` when unpublishing) refreshes the job and
 * shows the server's sentence.
 */
export function JobScreen({ id }: JobScreenProps) {
  const { space } = useTheme();
  const client = useQueryClient();
  const go = useGo();
  const goBack = useGoBack();
  const online = useIsOnline();
  const canRead = useCan('career.access');
  const canManage = useCan('career.manage');
  const query = useJob(id, canRead);
  const job = query.data;
  const retry = useRetryKey();

  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const working = useRef(false);
  const moreRef = useRef<View>(null);

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };

  if (!canRead) {
    return (
      <Screen testID="career-job-screen" navBar={<NavBar title="Job" leading={back} />}>
        <ForbiddenState testID="career-job-forbidden" />
      </Screen>
    );
  }

  if (!job) {
    let body: React.ReactNode;
    if (query.isError) {
      const status = statusOf(query.error);
      if (status === 403) body = <ForbiddenState testID="career-job-forbidden" />;
      else if (status === 404) {
        body = (
          <EmptyState
            testID="career-job-not-found"
            title="We can't find that job"
            message="It may have been deleted."
            icon="briefcase"
            tone="sand"
            action={{ label: 'Back to jobs', onPress: () => go(CAREER_HOME) }}
          />
        );
      } else {
        body = (
          <ErrorState
            testID="career-job-error"
            title="Couldn't load this job"
            error={query.error as ErrorLike}
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
          />
        );
      }
    } else {
      body = <SkeletonRow testID="career-job-skeleton" count={5} leading="square" card />;
    }
    return (
      <Screen testID="career-job-screen" navBar={<NavBar title="Job" leading={back} />}>
        {!online ? <OfflineBanner status="offline" /> : null}
        {body}
      </Screen>
    );
  }

  const publishing = !job.is_published;

  /** One write at a time: a second press while one is running does nothing. */
  const guarded = async (kind: Exclude<Busy, null>, run: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(kind);
    try {
      await run();
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  const togglePublished = async () => {
    const ok = await confirm(
      publishing
        ? {
            title: 'Publish this job?',
            message: 'It goes into the staff feed for everyone, and everyone gets a notification.',
            confirmLabel: 'Publish',
          }
        : {
            title: 'Unpublish this job?',
            message: 'It comes off the staff feed and the careers page. You can publish it again later.',
            confirmLabel: 'Unpublish',
          },
    );
    if (!ok) return;
    await guarded('publish', async () => {
      const operation = publishing ? 'publish' : 'unpublish';
      try {
        const updated = await (publishing ? publishJob : unpublishJob)(job.id, retry.keyFor({ operation, id: job.id }));
        retry.done();
        client.setQueryData(careerKeys.detail(job.id), { data: updated, meta: {} });
        refreshCareers(client, job.id);
        toast({ message: publishing ? 'Published to the staff feed' : 'Taken off the staff feed', tone: 'success' });
      } catch (error) {
        retry.settle(error);
        if (publishConflict(error) !== null && isApiError(error)) {
          // Someone else got there first: show what is true now, and say so in the server's words.
          void query.refetch();
          refreshCareers(client, job.id);
          toast({ message: error.message, tone: 'info' });
          return;
        }
        toast({ message: failureSentence(error, publishing ? "Couldn't publish. Check your connection." : "Couldn't unpublish. Check your connection."), tone: 'danger' });
      }
    });
  };

  const removeJob = async () => {
    const ok = await confirm({
      title: 'Delete this job?',
      message:
        "The job comes off the staff feed and the careers page. Its applications may be removed with it. This can't be undone.",
      confirmLabel: 'Delete',
      destructive: true,
      opener: moreRef,
    });
    if (!ok) return;
    await guarded('delete', async () => {
      try {
        await deleteJob(job.id, retry.keyFor({ operation: 'delete', id: job.id }));
      } catch (error) {
        retry.settle(error);
        // A job that is already gone is what the person asked for.
        if (statusOf(error) !== 404) {
          toast({ message: failureSentence(error, "Couldn't delete the job. Check your connection."), tone: 'danger' });
          return;
        }
      }
      retry.done();
      refreshCareers(client);
      toast({ message: 'Job deleted', tone: 'success' });
      goBack();
    });
  };

  const menu = [
    { label: 'Edit job', icon: 'pencil' as const, onPress: () => go(`/m/career/${job.id}/edit`) },
    { label: 'Delete job', destructive: true, disabled: !online, onPress: () => void removeJob() },
  ];

  const pay = payLine(job);
  const subtitle = jobSubtitle(job);
  const applicantsPath = `/m/career/${job.id}/applicants`;

  return (
    <Screen
      testID="career-job-screen"
      onRefresh={() => query.refetch()}
      bottomInset={canManage ? ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT + space.lg : 0}
      navBar={
        <NavBar
          title="Job"
          leading={back}
          trailing={
            canManage ? (
              <GlassButton testID="career-job-more" ref={moreRef} label="•••" accessibilityLabel="More actions" onPress={() => setMenuOpen(true)} />
            ) : undefined
          }
        />
      }
    >
      {!online ? <OfflineBanner status="offline" /> : null}

      <Group>
        <Card padded testID="career-job-header">
          <Text role="title2" accessibilityRole="header" testID="career-job-title">
            {job.title}
          </Text>
          {subtitle !== '' ? (
            <Text role="subhead" tone="muted" style={{ paddingTop: space.xs }}>
              {subtitle}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', paddingTop: space.md }}>
            <JobStatusPill job={job} />
          </View>
        </Card>
      </Group>

      <Group>
        <Section title="Details" variant="small">
          <Card separatorInset={space.lg}>
            <Row title="Vacancies" value={job.vacancies === null ? '–' : String(job.vacancies)} testID="career-job-vacancies" />
            <Row title="Job type" value={orDash(job.job_type)} />
            <Row title="Experience" value={orDash(job.experience)} />
            <Row title="Age" value={orDash(job.age)} />
            <Row title="Pay" value={pay.value} subtitle={pay.note} testID="career-job-pay" />
            <Row title="Starts" value={dateOrDash(job.start_date)} />
            <Row title="Expires" value={dateOrDash(job.expired_date)} />
            <Row title="Published" value={job.is_published ? dateOrDash(job.published_at) : 'Not published'} testID="career-job-published" />
            <Row title="Contact email" value={orDash(job.contact_email)} />
          </Card>
        </Section>
      </Group>

      {job.public_url ? (
        <Group footer="Anyone with this link can read the job and apply.">
          <Section title="Public link" variant="small">
            <PublicLink url={job.public_url} title={job.title} />
          </Section>
        </Group>
      ) : null}

      <Group>
        <Section title="Applicants" variant="small">
          <Card padded testID="career-job-counts">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {APPLICANT_STATUSES.map((status) => (
                <ApplicantStatusPill
                  key={status}
                  status={status}
                  count={job.applicants_by_status[status]}
                  testID={`career-job-count-${status}`}
                />
              ))}
            </View>
          </Card>
          <Card style={{ marginTop: space.md }}>
            <Row
              testID="career-job-applicants"
              icon="people"
              iconTone="sky"
              title="Applicants"
              value={String(job.applications_count)}
              accessibilityLabel={`Applicants, ${applicantCountLabel(job.applications_count)}`}
              onPress={() => go(applicantsPath)}
            />
          </Card>
        </Section>
      </Group>

      <TextSection title="Description" text={job.description} testID="career-job-description" />
      <TextSection title="Requirements" text={job.requirements} testID="career-job-requirements" />
      <TextSection title="Benefits" text={job.benefits} testID="career-job-benefits" />

      {canManage ? (
        <FloatingActionBar
          testID="career-job-bar"
          secondary={{ label: 'Applicants', onPress: () => go(applicantsPath) }}
          primary={{
            label: publishing ? 'Publish' : 'Unpublish',
            variant: publishing ? 'primary' : 'secondary',
            onPress: () => void togglePublished(),
            loading: busy === 'publish',
            loadingLabel: publishing ? 'Publishing' : 'Unpublishing',
            disabled: !online || busy !== null,
          }}
        />
      ) : null}

      <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={job.title} actions={menu} opener={moreRef} />
    </Screen>
  );
}

function failureSentence(error: unknown, fallback: string): string {
  return isApiError(error) && error.message && !error.isNetwork() ? error.message : fallback;
}

interface TextSectionProps {
  title: string;
  text: JobDetail['description'];
  testID: string;
}

/** A block of the posting's own text. Nothing is shown for an empty one. */
function TextSection({ title, text, testID }: TextSectionProps) {
  const body = (text ?? '').trim();
  if (body === '') return null;
  return (
    <Group>
      <Section title={title} variant="small">
        <Card padded>
          <Text role="body" selectable testID={testID}>
            {body}
          </Text>
        </Card>
      </Section>
    </Group>
  );
}
