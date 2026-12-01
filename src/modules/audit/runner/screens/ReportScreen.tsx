/**
 * /m/audit/report/[id]: the report of an inspection (task C-APP-AUD-02; acceptance 10). Built from `get_inspection`, as the
 * website's report page builds it (audit.md note 1: `client_report` is a diagnostic, not the report): the header, the score,
 * the sections with their answers, the flagged items, the photos and the signatures.
 *
 * Three actions: Share PDF (the website's PDF, a slow download that is never started twice by itself), Send report by e-mail
 * (behind `confirm()`, online only) and the status of that sending (`inspection_report_status`). A person who holds `audit.all`
 * also finds "Edit inspection", as the website's report offers to audit administrators: it opens the runner, which asks the
 * server first whether the inspection may still be changed.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsRestoring } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { ExportButton, PhotoStrip } from '@/features/opskit';
import { PortalImage, usePortalPhotos } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useOutbox, type OutboxEntry } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';
import {
  Banner,
  Button,
  Card,
  CountUp,
  EmptyState,
  ErrorState,
  NavBar,
  OfflineBanner,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Section,
  Skeleton,
  Text,
  photoName,
  useTheme,
  type IconName,
} from '@/ui';

import type { AuditMeta } from '../../api';
import { InspectionStatusPill } from '../../core/components/InspectionRow';
import { auditDateTime, auditDuration } from '../../dates';
import { inspectionSubtitle, villaLabel } from '../../core/format';
import { useGoBack } from '../../core/hooks';
import { INSPECTIONS_ROUTE, runRoute } from '../../core/routes';
import { INSPECTION_COMPLETE_KIND, inspectionIdOfEntry } from '../../outbox';
import type { Inspection, LinkedAction } from '../../schemas';
import { fetchInspection, fetchReportStatus, inspectionKey, isNotFound, pdfPath } from '../api';
import { SendReportSheet } from '../components/SendReportSheet';
import { useDropFinishedDraft } from '../draft';
import { answerText, listItems, type QuestionRow } from '../questions';
import { flaggedOf, pdfFileName, snaggingCount } from '../report';
import type { ReportStatus } from '../schemas';

export const SHARE_PDF_LABEL = 'Share PDF';
export const PDF_NOTE = 'The PDF can take a while to prepare. If it fails, tap again: we never start it twice for you.';
export const SEND_REPORT_LABEL = 'Send report by e-mail';
export const NOT_ANSWERED_WORD = 'Not answered';
export const NO_PHOTO_WORD = 'No photo';
export const SENT_WORD = 'Sent';
export const SENDING_WORD = 'Sending';
export const QUEUED_WORD = 'Queued';
export const QUEUED_UNKNOWN_WORD = 'Queued, progress unknown';
export const NOT_SENT_WORD = 'Could not be sent';
export const TIMED_OUT_WORD = 'Timed out';
export const TIMED_OUT_MESSAGE = 'Timed out waiting for the report to be sent. Please try again.';
export const EDIT_LABEL = 'Edit inspection';
export const ACTIONS_TITLE = 'Actions';
export const SIGNATURES_TITLE = 'Signatures';
export const SCORE_WORD = 'Score';
export const NO_SCORE_WORD = 'Not scored yet. An inspection is scored when it is completed.';
export const DASH = '—';
export const FLAGGED_WORD = 'Flagged';
export const NO_ACTION_WORD = 'No action yet';
export const OFFLINE_TITLE = 'You are offline';
export const OFFLINE_NOT_KEPT_MESSAGE = 'You are offline. This report is not saved on this phone yet.';
export const COMPLETING_ONLINE_MESSAGE = 'The server is completing it now. The report shows what the server holds until then.';
export const COMPLETING_OFFLINE_MESSAGE = 'It will be completed when the phone is back online. The report shows what the server holds now.';

/** How often the progress of a sent report is read, as the website's dialog does. */
export const REPORT_POLL_MS = 1500;
/** The website's patience with a worker that has not started yet (`inspection-report.js`): 120 reads, about 3 minutes. */
export const REPORT_MAX_MISSES = 120;

/** Whether the report worker has not taken the sending yet: nothing is known, or the sending still waits in its queue. */
export function workerNotStarted(state: ReportStatus | null): boolean {
  return !state || state.status === 'unknown' || state.stage === 'queued';
}

const ACTION_WORDS: Record<LinkedAction['status'], { label: string; icon: IconName; tone: 'coral' | 'sky' | 'grey' | 'teal' }> = {
  open: { label: 'Open', icon: 'alert', tone: 'coral' },
  in_progress: { label: 'In progress', icon: 'clock', tone: 'sky' },
  on_hold: { label: 'On hold', icon: 'clock', tone: 'grey' },
  completed: { label: 'Completed', icon: 'check-circle', tone: 'teal' },
};

const isWaiting = (entry: Pick<OutboxEntry, 'state'>): boolean => entry.state === 'pending' || entry.state === 'sending';

/** A report sent from this screen, and how far it got. */
interface Sending {
  /** What `inspection_report_status` reads; null after a replay (nothing to ask). */
  token: string | null;
  state: ReportStatus | null;
  recipients: string[];
  /** The report worker never took the sending: the waiting was given up. It is not the mail server's refusal. */
  timedOut?: boolean;
}

export function ReportScreen({ inspectionId }: { inspectionId: number }) {
  const theme = useTheme();
  const { space } = theme;
  const online = useIsOnline();
  const restoring = useIsRestoring();
  const router = useRouter();
  const goBack = useGoBack(INSPECTIONS_ROUTE);
  const canSend = useCan('audit.inspections');
  // The website's "Edit Inspection" (AUDIT_CAN_DELETE): a completed inspection may be changed at any time by audit administrators.
  const canEditAll = useCan('audit.all');
  const { entries, loaded } = useOutbox('audit');
  const [sheet, setSheet] = useState(false);
  const [sent, setSent] = useState<Sending | null>(null);
  const sendRef = useRef<View>(null);

  const query = useApiQuery<Inspection, AuditMeta, Inspection>(inspectionKey(inspectionId), ({ signal }) => fetchInspection(inspectionId, signal), {
    select: (page) => page.data,
  });

  // What is still on its way for this inspection: the report shows the server's copy, so the person must know.
  const waiting = useMemo(() => entries.filter((entry) => inspectionIdOfEntry(entry) === inspectionId && isWaiting(entry)), [entries, inspectionId]);
  const completing = waiting.some((entry) => entry.kind === INSPECTION_COMPLETE_KIND);
  useDropFinishedDraft(inspectionId, query.data ?? null, entries, loaded);

  // The progress of a sent report, read until it is sent or has failed.
  const token = sent?.token ?? null;
  const status = sent?.state?.status ?? null;
  useEffect(() => {
    if (token === null || status === 'done' || status === 'error') return;
    let alive = true;
    let misses = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async (): Promise<void> => {
      let state: ReportStatus | null = null;
      try {
        state = await fetchReportStatus(token);
      } catch {
        state = null;
      }
      if (!alive) return;
      // As on the website: a sending that waits in the queue for its worker counts as not started, and the wait is given up after 120 reads.
      if (workerNotStarted(state)) misses += 1;
      if (misses > REPORT_MAX_MISSES) {
        setSent((previous) => (previous ? { ...previous, timedOut: true, state: { status: 'error', stage: null, percent: 0, message: TIMED_OUT_MESSAGE, sent_to: null } } : previous));
        return;
      }
      setSent((previous) => (previous && state ? { ...previous, state } : previous));
      if (!state || (state.status !== 'done' && state.status !== 'error')) timer = setTimeout(() => void tick(), REPORT_POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [token, status]);

  const navBar = <NavBar title="Report" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} testID="audit-report-nav" />;

  if (!query.data) {
    if (query.error && !isNotFound(query.error)) {
      return (
        <Screen navBar={navBar} testID="audit-report-error-screen">
          <ErrorState error={query.error} title="We couldn't load this report" onRetry={() => void query.refetch()} retrying={query.isFetching} testID="audit-report-error" />
        </Screen>
      );
    }
    if (query.error) {
      return (
        <Screen navBar={navBar} testID="audit-report-missing-screen">
          <EmptyState icon="alert" tone="fill" title="This inspection no longer exists" message="It may have been deleted." testID="audit-report-missing" />
        </Screen>
      );
    }
    // Never opened on this phone and no connection: the read waits for one, so a skeleton would never end.
    if (!restoring && (query.fetchStatus === 'paused' || !online)) {
      return (
        <Screen navBar={navBar} testID="audit-report-offline-screen">
          <ErrorState error={{ code: 'network' }} title={OFFLINE_TITLE} message={OFFLINE_NOT_KEPT_MESSAGE} onRetry={() => void query.refetch()} testID="audit-report-offline-state" />
        </Screen>
      );
    }
    return (
      <Screen navBar={navBar} testID="audit-report-loading">
        <View style={{ gap: space.md }}>
          <Skeleton width={200} height={28} />
          <Skeleton width="100%" height={96} radius={18} />
          <Skeleton width="100%" height={160} radius={18} />
        </View>
      </Screen>
    );
  }

  const inspection = query.data;
  const flagged = flaggedOf(inspection);
  const snagging = snaggingCount(inspection);
  const title = inspection.title.trim() !== '' ? inspection.title : (inspection.template_name ?? 'Inspection');
  const villa = villaLabel(inspection.villa_selection);
  const subtitle = [inspectionSubtitle(inspection), villa !== '' ? `Villa: ${villa}` : ''].filter((part) => part !== '').join(' · ');

  return (
    <Screen navBar={navBar} onRefresh={() => query.refetch()} refreshing={query.isRefetching} testID="audit-report">
      <View style={{ gap: space.md }}>
        {!online ? <OfflineBanner status="offline" pendingCount={waiting.length} testID="audit-report-offline" /> : null}
        {completing ? <Banner tone="warn" icon="clock" title="This inspection is being completed" message={online ? COMPLETING_ONLINE_MESSAGE : COMPLETING_OFFLINE_MESSAGE} testID="audit-report-completing" /> : null}
        {!completing && waiting.length > 0 ? <Banner tone="warn" icon="cloud-off" title="Some changes are still on their way" message={`${String(waiting.length)} ${waiting.length === 1 ? 'change is' : 'changes are'} kept on this phone. The report shows what the server holds now.`} testID="audit-report-waiting" /> : null}

        <View style={[styles.block, { backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: space.md, gap: space.xs }]}>
          <Text role="caption" tone="muted" testID="audit-report-template">
            {inspection.template_name ?? ''}
          </Text>
          <Text role="title" tone="lagoon" accessibilityRole="header" testID="audit-report-title">
            {title}
          </Text>
          {subtitle !== '' ? (
            <Text role="subhead" tone="muted" testID="audit-report-subtitle">
              {subtitle}
            </Text>
          ) : null}
          {snagging !== null ? (
            <Text role="caption" tone="muted" testID="audit-report-snagging">
              {`${String(snagging)} ${snagging === 1 ? 'item' : 'items'} recorded`}
            </Text>
          ) : null}
          <View style={styles.scoreRow}>
            <View style={styles.scoreBlock}>
              <Text role="caption" tone="muted">
                {SCORE_WORD}
              </Text>
              {inspection.score !== null ? (
                <CountUp value={Math.round(inspection.score)} format={(value) => `${String(value)}%`} role="numeralXL" tone={inspection.score >= 70 ? 'tealInk' : 'danger'} testID="audit-report-score" />
              ) : (
                <Text role="numeralXL" tone="muted" testID="audit-report-score" accessibilityLabel={NO_SCORE_WORD}>
                  {DASH}
                </Text>
              )}
            </View>
            <InspectionStatusPill status={inspection.status} testID="audit-report-status" />
          </View>
          {inspection.score === null ? (
            <Text role="caption" tone="muted">
              {NO_SCORE_WORD}
            </Text>
          ) : null}
        </View>

        <Card testID="audit-report-meta">
          <Row title="Started" value={auditDateTime(inspection.started_at)} />
          <Row title="Completed" value={inspection.completed_at ? auditDateTime(inspection.completed_at) : DASH} />
          <Row title="Duration" value={inspection.duration_seconds !== null ? auditDuration(inspection.duration_seconds) : DASH} />
          <Row title="Points" value={`${String(inspection.earned_points ?? 0)} / ${String(inspection.total_points ?? 0)}`} testID="audit-report-points" />
        </Card>

        {flagged.length > 0 ? (
          <Section title={`${String(flagged.length)} flagged ${flagged.length === 1 ? 'item' : 'items'}`} testID="audit-report-flagged">
            <Card>
              {flagged.map((item) => (
                <Row
                  key={item.question.id}
                  title={item.question.label}
                  subtitle={item.section}
                  trailing={item.action ? <Pill label={ACTION_WORDS[item.action.status].label} icon={ACTION_WORDS[item.action.status].icon} tone={ACTION_WORDS[item.action.status].tone} /> : <Text role="caption" tone="muted">{NO_ACTION_WORD}</Text>}
                  accessibilityLabel={`${item.section}, ${item.question.label}, flagged${item.action ? `, ${ACTION_WORDS[item.action.status].label}` : ''}`}
                  testID={`audit-report-flag-${String(item.question.id)}`}
                />
              ))}
            </Card>
          </Section>
        ) : null}

        {inspection.sections.map((section) => {
          const questions = section.questions.filter((question) => question.type !== 'section_header' && question.type !== 'instruction');
          const answered = questions.filter((question) => isAnswered(question, inspection.signatures.length > 0)).length;
          return (
            <Section key={section.id} title={section.name} aside={questions.length > 0 ? `${String(answered)} / ${String(questions.length)}` : undefined}>
              <View style={[styles.block, { backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: space.md, gap: space.md }]}>
                {section.questions
                  .filter((question) => question.type === 'instruction')
                  .map((question) => (
                    <Text key={`note-${String(question.id)}`} role="body" light tone="muted">
                      {question.label}
                    </Text>
                  ))}
                {questions.map((question) => (
                  <AnswerBlock key={question.id} question={question} signed={inspection.signatures.length > 0} />
                ))}
              </View>
            </Section>
          );
        })}

        {inspection.signatures.length > 0 ? (
          <Section title={SIGNATURES_TITLE}>
            <View style={[styles.block, { backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: space.md, gap: space.md }]}>
              {inspection.signatures.map((signature) => (
                <View key={signature.id} style={styles.signature} testID={`audit-report-signature-${String(signature.id)}`}>
                  <PortalImage uri={signature.file_path} contentFit="contain" style={styles.signatureImage} accessibilityLabel={`Signature of ${signature.signer_name ?? 'the signer'}`} testID={`audit-report-signature-${String(signature.id)}-image`} />
                  <View style={{ flex: 1 }}>
                    <Text role="callout" tone="text">
                      {signature.signer_name ?? ''}
                    </Text>
                    {signature.signer_role ? (
                      <Text role="caption" tone="muted">
                        {signature.signer_role}
                      </Text>
                    ) : null}
                    <Text role="caption" tone="muted">
                      {signature.signed_at ? auditDateTime(signature.signed_at) : ''}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </Section>
        ) : null}

        <Section title={ACTIONS_TITLE} testID="audit-report-actions">
          <View style={[styles.block, { backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: space.md, gap: space.sm }]}>
            <ExportButton
              label={SHARE_PDF_LABEL}
              path={pdfPath(inspection.id)}
              fileName={pdfFileName(title, inspection.completed_at)}
              mime="application/pdf"
              tone="secondary"
              block
              testID="audit-report-pdf"
            />
            <Text role="caption" tone="muted" testID="audit-report-pdf-note">
              {PDF_NOTE}
            </Text>
            {canSend ? (
              <Button ref={sendRef} label={SEND_REPORT_LABEL} icon="mail" variant="secondary" block onPress={() => setSheet(true)} testID="audit-report-send" />
            ) : null}
            <SentStatus sent={sent} />
            {canEditAll ? (
              // The runner asks the server first who may change the inspection: this never opens one that may not be.
              <Button label={EDIT_LABEL} icon="pencil" variant="secondary" block onPress={() => router.push(runRoute(inspection.id) as never)} testID="audit-report-edit" />
            ) : null}
          </View>
        </Section>
      </View>

      <SendReportSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        inspection={inspection}
        opener={sendRef}
        onSent={(result, recipients) =>
          setSent({
            token: result.token,
            state: result.token ? { status: 'processing', stage: 'queued', percent: 1, message: 'Queued…', sent_to: result.sent_to ?? recipients.length } : null,
            recipients,
          })
        }
      />
    </Screen>
  );
}

/** Whether a question counts as answered in the report (a signature question: by the inspection's signatures). */
function isAnswered(question: QuestionRow, signed: boolean): boolean {
  if (question.type === 'signature') return signed;
  if (question.type === 'photo') return question.photos.length > 0;
  return question.answer_value !== null && question.answer_value !== '';
}

/** One question of a section: its label, its flag, its answer, its note and its photos. */
function AnswerBlock({ question, signed }: { question: QuestionRow; signed: boolean }) {
  const theme = useTheme();
  const { space } = theme;
  const items = question.type === 'snagging' || question.type === 'snagging_choice' || question.type === 'checkbox_timed' ? listItems(question.answer_value ?? '') : [];
  const words = question.type === 'photo' ? (question.photos.length > 0 ? '' : NO_PHOTO_WORD) : question.type === 'signature' ? (signed ? 'Signed' : NOT_ANSWERED_WORD) : answerText(question, question.answer_value) || NOT_ANSWERED_WORD;
  return (
    <View style={{ gap: space.xs }} testID={`audit-report-answer-${String(question.id)}`}>
      <View style={styles.answerHead}>
        <Text role="callout" tone="text" style={styles.grow}>
          {question.label}
        </Text>
        {question.is_flagged ? <Pill label={FLAGGED_WORD} icon="alert" tone="danger" /> : null}
      </View>
      {items.length > 0
        ? items.map((item, index) => (
            <Text key={index} role="subhead" tone={item.text.trim() !== '' || item.choice ? 'text' : 'muted'}>
              {`${String(index + 1)}. ${item.text !== '' ? item.text : NOT_ANSWERED_WORD}${item.choice ? ` · ${item.choice}` : ''}${item.flagged ? ` · ${FLAGGED_WORD}` : ''}`}
            </Text>
          ))
        : null}
      {question.type !== 'photo' && question.type !== 'signature' ? (
        <Text role="subhead" tone={words === NOT_ANSWERED_WORD ? 'muted' : 'text'} testID={`audit-report-value-${String(question.id)}`}>
          {words}
        </Text>
      ) : null}
      {question.answer_notes ? (
        <Text role="caption" tone="muted">
          {`Note: ${question.answer_notes}`}
        </Text>
      ) : null}
      {question.photos.length > 0 ? <ReportPhotos question={question} /> : null}
    </View>
  );
}

/**
 * The photos of one question, read-only. The portal serves its files to signed-in people only, and `file_path` may be a path on
 * the portal (`audit/photos/inspections/x.jpg`) or an address on another host, so the strip gets each photo's absolute address
 * with the person's headers when it is on the portal (`usePortalPhotos`). A tap on a photo opens it full screen in the shared
 * viewer (the strip does that); each photo is called "Photo 2 of 3, Minibar clean", and the strip adds "opens full screen".
 */
function ReportPhotos({ question }: { question: QuestionRow }) {
  const photos = usePortalPhotos(question.photos.map((photo, index) => ({ id: String(photo.id), uri: photo.file_path, label: `${photoName(index, question.photos.length)}, ${question.label}` })));
  return photos.length > 0 ? <PhotoStrip photos={photos} readOnly testID={`audit-report-photos-${String(question.id)}`} /> : null;
}

function SentStatus({ sent }: { sent: Sending | null }) {
  const state = sent?.state ?? null;
  if (!sent) return null;
  let icon: IconName = 'clock';
  let tone: 'coral' | 'sky' | 'grey' | 'teal' | 'danger' = 'sky';
  let word = QUEUED_WORD;
  if (sent.token === null) {
    icon = 'mail';
    tone = 'grey';
    word = QUEUED_UNKNOWN_WORD;
  } else if (state?.status === 'done') {
    icon = 'check-circle';
    tone = 'teal';
    word = SENT_WORD;
  } else if (sent.timedOut) {
    // The worker never came: the mail was not refused, and nothing says it could not be.
    icon = 'clock';
    tone = 'danger';
    word = TIMED_OUT_WORD;
  } else if (state?.status === 'error') {
    icon = 'alert';
    tone = 'danger';
    word = NOT_SENT_WORD;
  } else if (state && state.status !== 'unknown') {
    word = `${SENDING_WORD} · ${String(Math.round(state.percent ?? 0))}%`;
  }
  const detail = state?.message ?? '';
  return (
    <View style={{ gap: 6 }} testID="audit-report-sent">
      <Pill label={word} icon={icon} tone={tone} testID="audit-report-sent-pill" />
      {state && state.status !== 'done' && state.status !== 'error' && state.status !== 'unknown' ? <ProgressBar value={(state.percent ?? 0) / 100} height={4} accessibilityLabel="Sending the report" valueText={`${String(Math.round(state.percent ?? 0))} percent`} /> : null}
      {detail !== '' ? <Text role="caption" tone="muted">{detail}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 4 },
  scoreBlock: { gap: 2 },
  answerHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  signature: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  signatureImage: { width: 120, height: 48 },
});
