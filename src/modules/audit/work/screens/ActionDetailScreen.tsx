/**
 * One corrective action (`/m/audit/actions/[id]`, task C-APP-AUD-03, acceptance 1 and 3): what it is, who it is assigned to and when it
 * is due, the inspection and the question it came from, its photos, its history, its comments, and what a person with `audit.actions`
 * can do from here: change the status (an action sheet with the statuses the website offers), comment, and, with `audit.all`, delete.
 *
 * The screen is a scroll of Groups. The comment box is pinned under the scroll and rides on the keyboard. A person without the write
 * permission sees the same page without the Edit button, the status button, the comment box and Delete.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { FactsCard, useSubmit, type Fact } from '@/features/workflow';
import { useApiQuery } from '@/lib/query';
import { useIsOnline } from '@/lib/net';
import { Button, Card, ErrorState, ForbiddenState, GlassButton, Group, Row, Section, Skeleton, Text, toast, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { auditDateTime, zoneOf } from '../../dates';
import { useGoBack, useOpen } from '../../core/hooks';
import { inspectionRoute } from '../../core/routes';
import { auditKeys } from '../../keys';
import type { ActionStatus, Inspection } from '../../schemas';
import { changeActionStatus, commentOnAction, fetchAction, fetchInspection, fetchRecordHistory } from '../api';
import { ActionFormSheet } from '../components/ActionFormSheet';
import { CommentsCard, Composer, DetailFrame, DetailState, HistoryCard, OFFLINE_ERROR, PillRow, WorkPhotos, fact, isMissing } from '../components/DetailParts';
import { StatusSheet } from '../components/StatusSheet';
import { OVERDUE_PILL, actionIsOverdue, actionStatusPill, assigneeText, dueText, findSource, historyLines, priorityPill, statusTargets, type HistorySource, type PillSpec } from '../format';
import { OFFLINE, refreshAfter, useKeptKey, useOnlineWrite, useWorkAccess, useWorkDelete } from '../hooks';
import { workKeys } from '../keys';
import { ACTIONS_ROUTE } from '../routes';
import type { ActionDetail } from '../schemas';

/** The answer of the question an action came from, as a pill: "No" is the reason the action exists. */
export function answerPill(answer: string | null): PillSpec {
  if (answer === null || answer.trim() === '') return { tone: 'grey', icon: 'circle-dash', label: 'No answer' };
  if (answer.toLowerCase() === 'no') return { tone: 'coral', icon: 'alert', label: 'Answered No' };
  if (answer.toLowerCase() === 'yes') return { tone: 'teal', icon: 'check-circle', label: 'Answered Yes' };
  return { tone: 'sky', icon: 'comment', label: `Answered ${answer}` };
}

export interface ActionDetailScreenProps {
  id: number;
}

export function ActionDetailScreen({ id }: ActionDetailScreenProps) {
  const client = useQueryClient();
  const access = useWorkAccess();
  const goBack = useGoBack(ACTIONS_ROUTE);
  const open = useOpen();
  const online = useIsOnline();
  const onlineWrite = useOnlineWrite();
  // The keys of the comment writes, and those of the status steps.
  const comments = useKeptKey();
  const steps = useKeptKey();
  const remove = useWorkDelete('action');
  const { space } = useTheme();

  const [statusSheet, setStatusSheet] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  const [editing, setEditing] = useState(false);
  const statusRef = useRef<View>(null);
  const editRef = useRef<View>(null);
  const deleteRef = useRef<View>(null);
  // The status chosen in the sheet, for the one write it starts.
  const chosen = useRef('');

  const query = useApiQuery<ActionDetail, AuditMeta>(auditKeys.action(id), ({ signal }) => fetchAction(id, signal), { enabled: access.access });
  const zone = zoneOf(query.data?.meta);
  const action = query.data?.data;
  const ready = action !== undefined;

  // The inspection and the question it came from (the core's key, so the runner and the report share the answer).
  const inspectionId = action?.inspection_id ?? 0;
  const inspection = useApiQuery<Inspection, AuditMeta>(auditKeys.inspection(inspectionId), ({ signal }) => fetchInspection(inspectionId, signal), {
    enabled: ready && inspectionId !== 0,
  });
  const source = action && inspection.data ? findSource(inspection.data.data, action.answer_id) : null;
  const inspectionData = inspection.data?.data;

  // Its history: the activity log's rows about it, for a person who may read the log. The key is the action's own with "history", so
  // a notice about this action alone makes it stale.
  const history = useApiQuery<HistorySource[], AuditMeta>(workKeys.history('action', id), ({ signal }) => fetchRecordHistory('action', id, signal), {
    enabled: ready && access.activityLog,
  });
  const lines = action && history.data ? historyLines('action', action.id, history.data.data, zoneOf(history.data.meta)) : [];

  const { submit: send, busy: sending } = useSubmit<[string], boolean>(async (body) => {
    const payload = { action_id: id, comment: body };
    const done = await onlineWrite(() => comments.keyed(payload, (key) => commentOnAction(id, body, key)));
    if (done === OFFLINE) return false;
    // Saved: the same words typed again are a new comment, under a new key.
    comments.forget(payload);
    void refreshAfter(client, 'action', id, 'updated');
    return true;
  });

  const { submit: changeStatus } = useSubmit<[], void>(async () => {
    const to = chosen.current as ActionStatus;
    const payload = { id, status: to };
    const done = await onlineWrite(() => steps.keyed(payload, (key) => changeActionStatus(id, to, key)));
    if (done === OFFLINE) return;
    steps.forget(payload);
    void refreshAfter(client, 'action', id, 'updated');
    toast({ message: `Status changed to ${actionStatusPill(to).label}`, tone: 'success' });
  });

  /** Deletes it and, once it is gone, back to the list. */
  const onDelete = (recordId: number) =>
    void remove(recordId, deleteRef).then((deleted) => {
      if (deleted) goBack();
    });

  if (!access.access) {
    return (
      <DetailFrame testID="audit-action-detail" title="Action" onBack={goBack}>
        <Group>
          <ForbiddenState testID="audit-action-detail-forbidden" />
        </Group>
      </DetailFrame>
    );
  }

  const canEdit = ready && access.actions && action.status !== 'completed';
  const targets = ready ? statusTargets('action', action.status) : [];
  const facts: Fact[] = ready
    ? [
        fact('Assigned to', assigneeText(action.assigned_name), 'people'),
        fact('Due', dueText(action.due_date, zone), 'cal'),
        fact('Created', [auditDateTime(action.created_at, zone), action.creator_name].filter((part) => typeof part === 'string' && part !== '').join(' · ') || 'Unknown', 'clock'),
        ...(action.completed_at ? [fact('Completed', auditDateTime(action.completed_at, zone) || 'Completed', 'check-circle')] : []),
      ]
    : [];

  const body = ready ? (
    <>
      <Group>
        <Card padded testID="audit-action-header">
          <View style={{ gap: space.sm }}>
            <Text role="title2" accessibilityRole="header">
              {action.title}
            </Text>
            {action.description ? (
              <Text role="body" tone="muted">
                {action.description}
              </Text>
            ) : null}
            <PillRow
              testID="audit-action-pills"
              pills={[actionStatusPill(action.status), priorityPill(action.priority), ...(actionIsOverdue(action, zone) ? [OVERDUE_PILL] : [])]}
            />
          </View>
        </Card>
        {access.actions && targets.length > 0 ? (
          <Button ref={statusRef} testID="audit-action-status" label="Change status" icon="refresh" block onPress={() => setStatusSheet({ visible: true, opener: statusRef })} />
        ) : null}
      </Group>

      <Group>
        <FactsCard testID="audit-action-facts" facts={facts} />
      </Group>

      {action.inspection_id !== null ? (
        <Group>
          <Section title="From an inspection">
            {inspectionData ? (
              <Card testID="audit-action-source">
                <Row
                  testID="audit-action-inspection"
                  icon="clip"
                  title={inspectionData.title}
                  subtitle={source?.sectionName}
                  accessibilityHint={inspectionData.status === 'completed' ? 'Opens the report' : 'Opens the inspection'}
                  onPress={() => open(inspectionRoute(inspectionData))}
                />
                <View style={{ padding: space.md, gap: space.sm }}>
                  {source ? (
                    <>
                      <Text role="callout">{source.questionLabel}</Text>
                      <PillRow testID="audit-action-answer" pills={[answerPill(source.answerValue)]} />
                      {source.notes ? (
                        <Text role="body" tone="muted">
                          {source.notes}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <Text role="body" tone="muted">
                      The question it came from is no longer in this inspection.
                    </Text>
                  )}
                </View>
              </Card>
            ) : inspection.isPending && (online || inspection.fetchStatus !== 'paused') ? (
              <Card padded>
                <Skeleton width="70%" />
                <Skeleton width="45%" style={{ marginTop: space.sm }} />
              </Card>
            ) : isMissing(inspection.error) ? (
              // Only a 404 says the inspection is gone.
              <Row testID="audit-action-inspection-gone" icon="clip" title="The inspection it came from is gone" />
            ) : (
              // Any other failure (offline with nothing saved, a lost connection, a 5xx): say so and offer to read it again.
              <Card>
                <ErrorState
                  testID="audit-action-inspection-error"
                  title="Couldn't load the inspection"
                  error={(online ? inspection.error : OFFLINE_ERROR) as ErrorLike}
                  onRetry={() => void inspection.refetch()}
                  retrying={inspection.isRefetching}
                />
              </Card>
            )}
          </Section>
        </Group>
      ) : null}

      {action.photos.length > 0 ? (
        <Group>
          <Section title="Photos">
            <WorkPhotos photos={action.photos} testID="audit-action-photos" />
          </Section>
        </Group>
      ) : null}

      {access.activityLog && lines.length > 0 ? (
        <Group>
          <Section title="History">
            <HistoryCard lines={lines} testID="audit-action-history" />
          </Section>
        </Group>
      ) : null}

      <Group>
        <Section title={action.comments.length === 0 ? 'Comments' : `Comments (${action.comments.length})`}>
          <CommentsCard comments={action.comments} zone={zone} testID="audit-action-comments" />
        </Section>
      </Group>

      {access.actions && access.canDelete ? (
        <Group>
          <Card>
            <View ref={deleteRef} collapsable={false}>
              <Row testID="audit-action-delete" icon="x" title="Delete action" destructive onPress={() => onDelete(action.id)} />
            </View>
          </Card>
        </Group>
      ) : null}
    </>
  ) : (
    <DetailState
      pending={query.isPending}
      paused={query.fetchStatus === 'paused'}
      error={query.error}
      online={online}
      onRetry={() => void query.refetch()}
      retrying={query.isRefetching}
      onBack={goBack}
      errorTitle="Couldn't load this action"
      missingLabel="this action"
      testID="audit-action-detail"
    />
  );

  return (
    <>
      <DetailFrame
        testID="audit-action-detail"
        title="Action"
        onBack={goBack}
        trailing={canEdit ? <GlassButton ref={editRef} icon="pencil" accessibilityLabel="Edit action" testID="audit-action-edit" onPress={() => setEditing(true)} /> : undefined}
        footer={ready && access.actions ? <Composer onSend={async (body) => (await send(body)) === true} busy={sending} testID="audit-action-composer" /> : undefined}
        onRefresh={() => query.refetch()}
        refreshing={query.isRefetching}
      >
        {body}
      </DetailFrame>
      {ready ? (
        <>
          <StatusSheet
            visible={statusSheet.visible}
            kind="action"
            current={action.status}
            opener={statusSheet.opener}
            onClose={() => setStatusSheet({ visible: false })}
            onChoose={(status) => {
              chosen.current = status;
              void changeStatus();
            }}
          />
          <ActionFormSheet visible={editing} action={action} opener={editRef} onClose={() => setEditing(false)} />
        </>
      ) : null}
    </>
  );
}
