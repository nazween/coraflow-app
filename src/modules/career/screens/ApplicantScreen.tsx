import React, { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';

import { getAccessToken, isApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { downloadAndShare } from '@/lib/files';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  ActionSheet,
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { cvPath } from '../api';
import { appliedLine } from '../components/ApplicantRow';
import { ApplicantStatusPill } from '../components/StatusPill';
import { useApplicant } from '../hooks';
import { mailtoLink, telLink, webLink } from '../links';
import { useGo, useGoBack } from '../navigation';
import { APPLICANT_STATUSES, APPLICANT_STATUS_LABELS, type Applicant, type ApplicantStatus, type CvType } from '../schemas';
import { requestApplicantStatus } from '../status';

export interface ApplicantScreenProps {
  /** `add_jobs.id`, from the route. */
  jobId: string;
  /** `apply_for_jobs.id`, from the route. */
  applicationId: string;
}

export const CV_GONE_MESSAGE = 'This CV is no longer on file';
export const CV_FAILED_MESSAGE = "Couldn't download the CV. Check your connection and try again.";

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/** The share sheet's type of each CV file type the application form takes. */
const CV_MIME: Record<CvType, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * The name and type the downloaded CV is saved and shared under: "Test Applicant CV.docx" for a Word CV. The file type comes
 * from `cv_type` (the extension only); when the server does not say, the CV is taken to be a PDF.
 */
export function cvFile(applicant: Applicant): { fileName: string; mime: string } {
  const type: CvType = applicant.cv_type ?? 'pdf';
  const name = applicant.name.trim();
  return { fileName: `${name === '' ? 'Applicant' : name} CV.${type}`, mime: CV_MIME[type] };
}

/**
 * One application (CAR-07 to CAR-09): who applied and when, their e-mail and phone number (rows that open the mail and phone
 * apps), pay and start expectations, the message and cover letter, their links (opened in the in-app browser, only when they
 * are real web addresses), and the status. A person with `career.manage` can change the status (an action sheet; the change shows
 * at once and goes through the outbox) and, when the application has a CV, download it.
 *
 * Nothing here shows or keeps an IP address: the schema never reads it.
 */
export function ApplicantScreen({ jobId, applicationId }: ApplicantScreenProps) {
  const { space } = useTheme();
  const client = useQueryClient();
  const go = useGo();
  const goBack = useGoBack(`/m/career/${jobId}/applicants`);
  const online = useIsOnline();
  const canRead = useCan('career.access');
  const canManage = useCan('career.manage');
  const { applicant, list, searching } = useApplicant(jobId, applicationId, canRead);

  const [statusSheet, setStatusSheet] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const downloadBusy = useRef(false);
  const statusButton = useRef<View>(null);

  const navBar = <NavBar title="Applicant" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;

  if (!canRead) {
    return (
      <Screen testID="career-applicant-screen" navBar={navBar}>
        <ForbiddenState testID="career-applicant-forbidden" />
      </Screen>
    );
  }

  if (!applicant) {
    let body: React.ReactNode;
    if (list.data === undefined && list.isError) {
      const status = statusOf(list.error);
      if (status === 403) body = <ForbiddenState testID="career-applicant-forbidden" />;
      else if (status === 404) body = notFound(() => go('/m/career'));
      else {
        body = (
          <ErrorState
            testID="career-applicant-error"
            title="Couldn't load this application"
            error={list.error as ErrorLike}
            onRetry={() => void list.refetch()}
            retrying={list.isRefetching}
          />
        );
      }
    } else if (list.data === undefined || searching) {
      body = <SkeletonRow testID="career-applicant-skeleton" count={4} leading="circle" card />;
    } else if (list.isFetchNextPageError) {
      body = (
        <ErrorState
          testID="career-applicant-error"
          title="Couldn't load this application"
          error={list.error as ErrorLike | null}
          onRetry={() => void list.fetchNextPage()}
          retrying={list.isFetchingNextPage}
        />
      );
    } else {
      body = notFound(() => go(`/m/career/${jobId}/applicants`));
    }
    return (
      <Screen testID="career-applicant-screen" navBar={navBar}>
        {!online ? <OfflineBanner status="offline" /> : null}
        {body}
      </Screen>
    );
  }

  const name = applicant.name.trim() === '' ? 'No name given' : applicant.name;
  const mail = mailtoLink(applicant.email);
  const tel = telLink(applicant.phone);
  const linkedin = webLink(applicant.linkedin_url);
  const portfolio = webLink(applicant.portfolio_url);

  const open = async (link: string) => {
    try {
      await Linking.openURL(link);
    } catch {
      toast({ message: "Couldn't open that on this phone.", tone: 'info' });
    }
  };
  const browse = async (link: string) => {
    try {
      await WebBrowser.openBrowserAsync(link);
    } catch {
      toast({ message: "Couldn't open that page.", tone: 'info' });
    }
  };

  const changeStatus = (target: ApplicantStatus) => {
    if (target === applicant.status) return;
    void requestApplicantStatus({ client, jobId, applicationId: applicant.id, target });
  };

  const downloadCv = async () => {
    if (downloadBusy.current) return;
    downloadBusy.current = true;
    setDownloading(true);
    try {
      const { fileName, mime } = cvFile(applicant);
      const result = await downloadAndShare({
        url: cvPath(jobId, applicant.id),
        fileName,
        mime,
        getToken: getAccessToken,
        title: 'Applicant CV',
      });
      if (!result.shared) toast({ message: "This phone can't share files.", tone: 'info' });
    } catch (error) {
      if (statusOf(error) === 404) toast({ message: CV_GONE_MESSAGE, tone: 'info' });
      else toast({ message: isApiError(error) && error.message && !error.isNetwork() ? error.message : CV_FAILED_MESSAGE, tone: 'danger' });
    } finally {
      downloadBusy.current = false;
      setDownloading(false);
    }
  };

  const statusActions = APPLICANT_STATUSES.map((value) => ({
    label: APPLICANT_STATUS_LABELS[value],
    icon: value === applicant.status ? ('check' as const) : undefined,
    onPress: () => changeStatus(value),
  }));

  const availability = formatDate(applicant.availability_date);

  return (
    <Screen testID="career-applicant-screen" onRefresh={() => list.refetch()} navBar={navBar}>
      {!online ? <OfflineBanner status="offline" /> : null}

      <Group>
        <Card padded testID="career-applicant-header">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Avatar name={applicant.name} size={64} />
            <View style={{ flex: 1, gap: space.xs }}>
              <Text role="title2" accessibilityRole="header" testID="career-applicant-name">
                {name}
              </Text>
              <Text role="subhead" tone="muted" testID="career-applicant-applied">
                {appliedLine(applicant.applied_at)}
              </Text>
              <View style={{ flexDirection: 'row' }}>
                <ApplicantStatusPill status={applicant.status} testID="career-applicant-status" />
              </View>
            </View>
          </View>
        </Card>
      </Group>

      <Group>
        <Section title="Contact" variant="small">
          <Card separatorInset={64}>
            {applicant.email && applicant.email.trim() !== '' ? (
              <Row
                testID="career-applicant-email"
                icon="mail"
                iconTone="sky"
                title={applicant.email}
                subtitle="Email"
                accessibilityLabel={`Email, ${applicant.email}`}
                accessibilityHint={mail ? 'Opens your mail app' : undefined}
                onPress={mail ? () => void open(mail) : undefined}
                chevron={mail ? undefined : false}
              />
            ) : null}
            {applicant.phone && applicant.phone.trim() !== '' ? (
              <Row
                testID="career-applicant-phone"
                icon="phone"
                iconTone="sky"
                title={applicant.phone}
                subtitle="Phone"
                accessibilityLabel={`Phone, ${applicant.phone}`}
                accessibilityHint={tel ? 'Calls this number' : undefined}
                onPress={tel ? () => void open(tel) : undefined}
                chevron={tel ? undefined : false}
              />
            ) : null}
            {!applicant.email && !applicant.phone ? <Row title="No contact details given" chevron={false} /> : null}
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Application" variant="small">
          <Card separatorInset={space.lg}>
            <Row title="Expected salary" value={orDash(applicant.expected_salary)} />
            <Row title="Available from" value={availability || '–'} />
          </Card>
        </Section>
      </Group>

      {linkedin !== null || portfolio !== null || applicant.linkedin_url || applicant.portfolio_url ? (
        <Group>
          <Section title="Links" variant="small">
            <Card separatorInset={64}>
              {applicant.linkedin_url ? (
                <Row
                  testID="career-applicant-linkedin"
                  icon="people"
                  iconTone="sky"
                  title="LinkedIn"
                  subtitle={applicant.linkedin_url}
                  accessibilityLabel={`LinkedIn, ${applicant.linkedin_url}`}
                  accessibilityHint={linkedin ? 'Opens the page in the browser' : undefined}
                  onPress={linkedin ? () => void browse(linkedin) : undefined}
                  chevron={linkedin ? undefined : false}
                />
              ) : null}
              {applicant.portfolio_url ? (
                <Row
                  testID="career-applicant-portfolio"
                  icon="board"
                  iconTone="sky"
                  title="Portfolio"
                  subtitle={applicant.portfolio_url}
                  accessibilityLabel={`Portfolio, ${applicant.portfolio_url}`}
                  accessibilityHint={portfolio ? 'Opens the page in the browser' : undefined}
                  onPress={portfolio ? () => void browse(portfolio) : undefined}
                  chevron={portfolio ? undefined : false}
                />
              ) : null}
            </Card>
          </Section>
        </Group>
      ) : null}

      <TextSection title="Message" text={applicant.message} testID="career-applicant-message" />
      <TextSection title="Cover letter" text={applicant.cover_letter} testID="career-applicant-cover-letter" />

      {canManage ? (
        <Group>
          <Section title="Actions" variant="small">
            <Card padded>
              <View style={{ gap: space.md }}>
                <Button
                  ref={statusButton}
                  testID="career-applicant-change-status"
                  variant="secondary"
                  icon="pencil"
                  label="Change status"
                  accessibilityHint="Opens the list of statuses"
                  onPress={() => setStatusSheet(true)}
                  block
                />
                {applicant.cv_available ? (
                  <Button
                    testID="career-applicant-cv"
                    variant="secondary"
                    icon="clip"
                    label="Download CV"
                    loading={downloading}
                    loadingLabel="Downloading"
                    disabled={!online}
                    onPress={() => void downloadCv()}
                    block
                  />
                ) : null}
              </View>
            </Card>
          </Section>
        </Group>
      ) : null}

      <ActionSheet
        visible={statusSheet}
        onClose={() => setStatusSheet(false)}
        title="Set the status"
        message={`${name} is ${APPLICANT_STATUS_LABELS[applicant.status].toLowerCase()} now.`}
        actions={statusActions}
        opener={statusButton}
      />
    </Screen>
  );
}

function orDash(value: string | null | undefined): string {
  return value && value.trim() !== '' ? value : '–';
}

function notFound(onBack: () => void) {
  return (
    <EmptyState
      testID="career-applicant-not-found"
      title="We can't find that application"
      message="It may have been removed with the job."
      icon="people"
      tone="sand"
      action={{ label: 'Back to applicants', onPress: onBack }}
    />
  );
}

interface TextSectionProps {
  title: string;
  text: string | null;
  testID: string;
}

/** What the applicant wrote. Nothing is shown for an empty one. */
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
