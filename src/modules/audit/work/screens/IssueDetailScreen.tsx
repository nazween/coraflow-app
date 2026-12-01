/**
 * One issue (`/m/audit/issues/[id]`, task C-APP-AUD-03, acceptance 4): what it is, where, who reported it, its photos and its comments,
 * and what a person with `audit.issues` can do from here: change the status (Start progress, Resolve, Reopen: the website's buttons),
 * resolve it with a note, comment, and, with `audit.all`, delete.
 *
 * The screen is a scroll of Groups. The comment box is pinned under the scroll and rides on the keyboard. A person without the write
 * permission sees the same page without the Edit button, the status button, the comment box and Delete.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { FactsCard, useSubmit, type Fact } from '@/features/workflow';
import { useIsOnline } from '@/lib/net';
import { useApiQuery } from '@/lib/query';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Card, ForbiddenState, GlassButton, Group, Row, Section, Text, errorSentence, toast, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import type { AuditMeta } from '../../api';
import { auditDateTime, zoneOf } from '../../dates';
import { useGoBack } from '../../core/hooks';
import { auditKeys } from '../../keys';
import type { AuditLocation } from '../../schemas';
import { changeIssueStatus, commentOnIssue, fetchIssue, fetchLocations, resolveIssue } from '../api';
import { CommentsCard, Composer, DetailFrame, DetailState, PillRow, WorkPhotos, fact } from '../components/DetailParts';
import { IssueFormSheet } from '../components/IssueFormSheet';
import { ResolveSheet, StatusSheet } from '../components/StatusSheet';
import { OVERDUE_PILL, assigneeText, dueText, isIssueOverdue, issueCategoryPill, issueLocationName, issueStatusPill, priorityPill, statusTargets, statusVerb } from '../format';
import { OFFLINE, refreshAfter, useKeptKey, useOnlineWrite, useWorkAccess, useWorkDelete } from '../hooks';
import { ISSUES_ROUTE } from '../routes';
import { issueStatusPayload, type IssueDetail, type IssueStatus } from '../schemas';

export interface IssueDetailScreenProps {
  id: number;
}

export function IssueDetailScreen({ id }: IssueDetailScreenProps) {
  const client = useQueryClient();
  const access = useWorkAccess();
  const goBack = useGoBack(ISSUES_ROUTE);
  const online = useIsOnline();
  const onlineWrite = useOnlineWrite();
  // The keys of the comment writes (the box and the note of a resolve), and those of the status step and the resolve.
  const comments = useKeptKey();
  const steps = useKeptKey();
  const remove = useWorkDelete('issue');
  const { space } = useTheme();

  const [statusSheet, setStatusSheet] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  const [resolving, setResolving] = useState<{ visible: boolean; opener?: SheetProps['opener'] }>({ visible: false });
  const [editing, setEditing] = useState(false);
  const statusRef = useRef<View>(null);
  const editRef = useRef<View>(null);
  const deleteRef = useRef<View>(null);
  // The status chosen in the sheet, for the one write it starts.
  const chosen = useRef('');

  const query = useApiQuery<IssueDetail, AuditMeta>(auditKeys.issue(id), ({ signal }) => fetchIssue(id, signal), { enabled: access.access });
  const zone = zoneOf(query.data?.meta);
  const issue = query.data?.data;
  const ready = issue !== undefined;

  // The website's places: the detail answer names no location, so the place is looked up by its id.
  const locations = useApiQuery<AuditLocation[], AuditMeta, AuditLocation[]>(auditKeys.locations(), ({ signal }) => fetchLocations(signal), {
    select: (page) => page.data,
  });

  const { submit: send, busy: sending } = useSubmit<[string], boolean>(async (body) => {
    const payload = { issue_id: id, comment: body };
    const done = await onlineWrite(() => comments.keyed(payload, (key) => commentOnIssue(id, body, key)));
    if (done === OFFLINE) return false;
    // Saved: the same words typed again are a new comment, under a new key.
    comments.forget(payload);
    void refreshAfter(client, 'issue', id, 'updated');
    return true;
  });

  const { submit: changeStatus, busy: changingStatus } = useSubmit<[], void>(async () => {
    if (issue === undefined) return;
    const to = chosen.current as Exclude<IssueStatus, 'resolved'>;
    const payload = issueStatusPayload(issue, to);
    // The website's Start progress and Reopen, with the issue's fields: save_issue with the status.
    const done = await onlineWrite(() => steps.keyed(payload, (key) => changeIssueStatus(issue, to, key)));
    if (done === OFFLINE) return;
    steps.forget(payload);
    void refreshAfter(client, 'issue', id, 'updated');
    toast({ message: `Status changed to ${issueStatusPill(to).label}`, tone: 'success' });
  });

  /**
   * Resolves the issue, with the note first: the website's `resolve_issue` takes only the id and stores no note, so a note is sent as
   * the last comment of the issue before the issue is resolved. If the note is refused the issue is left as it is.
   *
   * The note's key is kept until the resolve succeeded, not forgotten when the comment did: when the resolve fails after the note went
   * out (a lost answer, a 5xx), a second try sends the note under the same key and the server replays its first answer instead of adding
   * the note twice.
   */
  const resolve = async (note: string): Promise<boolean> => {
    const commentedWith = note !== '' ? { issue_id: id, comment: note } : undefined;
    const resolvingWith = { resolve_issue: id };
    try {
      if (commentedWith !== undefined) {
        const commented = await onlineWrite(() => comments.keyed(commentedWith, (key) => commentOnIssue(id, note, key)));
        if (commented === OFFLINE) return false;
      }
      const done = await onlineWrite(() => steps.keyed(resolvingWith, (key) => resolveIssue(id, key)));
      if (done === OFFLINE) return false;
    } catch (error) {
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
      return false;
    }
    if (commentedWith !== undefined) comments.forget(commentedWith);
    steps.forget(resolvingWith);
    void refreshAfter(client, 'issue', id, 'updated');
    toast({ message: 'Issue resolved', tone: 'success' });
    return true;
  };

  /** Deletes it and, once it is gone, back to the list. */
  const onDelete = (recordId: number) =>
    void remove(recordId, deleteRef).then((deleted) => {
      if (deleted) goBack();
    });

  if (!access.access) {
    return (
      <DetailFrame testID="audit-issue-detail" title="Issue" onBack={goBack}>
        <Group>
          <ForbiddenState testID="audit-issue-detail-forbidden" />
        </Group>
      </DetailFrame>
    );
  }

  const canEdit = ready && access.issues && issue.status !== 'resolved';
  const targets = ready ? statusTargets('issue', issue.status) : [];
  // With one way forward the button names it ("Resolve"); with two it opens the list.
  const buttonLabel = issue && targets.length === 1 ? statusVerb('issue', issue.status, targets[0]) : 'Change status';
  const locationName = issue ? issueLocationName({ location_id: issue.location_id, location_name: issue.location_name }, locations.data ?? []) : null;
  const facts: Fact[] = issue
    ? [
        fact('Reported by', issue.reporter_name ?? 'Someone', 'people'),
        fact('Location', locationName ?? 'No location', 'pin'),
        fact('Assigned to', assigneeText(issue.assigned_name), 'people'),
        fact('Created', auditDateTime(issue.created_at, zone) || 'Unknown', 'clock'),
        ...(issue.due_date ? [fact('Due', dueText(issue.due_date, zone), 'cal')] : []),
        ...(issue.resolved_at ? [fact('Resolved', auditDateTime(issue.resolved_at, zone) || 'Resolved', 'check-circle')] : []),
      ]
    : [];

  const body = ready ? (
    <>
      <Group>
        <Card padded testID="audit-issue-header">
          <View style={{ gap: space.sm }}>
            <Text role="title2" accessibilityRole="header">
              {issue.title}
            </Text>
            {issue.description ? (
              <Text role="body" tone="muted">
                {issue.description}
              </Text>
            ) : null}
            <PillRow
              testID="audit-issue-pills"
              pills={[issueStatusPill(issue.status), issueCategoryPill(issue.category), priorityPill(issue.priority), ...(isIssueOverdue(issue, zone) ? [OVERDUE_PILL] : [])]}
            />
          </View>
        </Card>
        {access.issues && targets.length > 0 ? (
          <Button
            ref={statusRef}
            testID="audit-issue-status"
            label={buttonLabel}
            icon={targets.length === 1 && targets[0] === 'resolved' ? 'check-circle' : 'refresh'}
            block
            loading={changingStatus}
            loadingLabel="Saving..."
            // With one way forward the button does it: Resolve asks for the note at once, Reopen reopens. Two or more open the sheet.
            onPress={() => {
              if (targets.length === 1 && targets[0] === 'resolved') {
                setResolving({ visible: true, opener: statusRef });
              } else if (targets.length === 1) {
                chosen.current = targets[0];
                void changeStatus();
              } else {
                setStatusSheet({ visible: true, opener: statusRef });
              }
            }}
          />
        ) : null}
      </Group>

      <Group>
        <FactsCard testID="audit-issue-facts" facts={facts} />
      </Group>

      {issue.photos.length > 0 ? (
        <Group>
          <Section title="Photos">
            <WorkPhotos photos={issue.photos} testID="audit-issue-photos" />
          </Section>
        </Group>
      ) : null}

      <Group>
        <Section title={issue.comments.length === 0 ? 'Comments' : `Comments (${issue.comments.length})`}>
          <CommentsCard comments={issue.comments} zone={zone} testID="audit-issue-comments" />
        </Section>
      </Group>

      {access.issues && access.canDelete ? (
        <Group>
          <Card>
            <View ref={deleteRef} collapsable={false}>
              <Row testID="audit-issue-delete" icon="x" title="Delete issue" destructive onPress={() => onDelete(issue.id)} />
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
      errorTitle="Couldn't load this issue"
      missingLabel="this issue"
      testID="audit-issue-detail"
    />
  );

  return (
    <>
      <DetailFrame
        testID="audit-issue-detail"
        title="Issue"
        onBack={goBack}
        trailing={canEdit ? <GlassButton ref={editRef} icon="pencil" accessibilityLabel="Edit issue" testID="audit-issue-edit" onPress={() => setEditing(true)} /> : undefined}
        footer={ready && access.issues ? <Composer onSend={async (body) => (await send(body)) === true} busy={sending} testID="audit-issue-composer" /> : undefined}
        onRefresh={() => query.refetch()}
        refreshing={query.isRefetching}
      >
        {body}
      </DetailFrame>
      {ready ? (
        <>
          <StatusSheet
            visible={statusSheet.visible}
            kind="issue"
            current={issue.status}
            opener={statusSheet.opener}
            onClose={() => setStatusSheet({ visible: false })}
            onChoose={(status) => {
              if (status === 'resolved') {
                setResolving({ visible: true, opener: statusRef });
                return;
              }
              chosen.current = status;
              void changeStatus();
            }}
          />
          <ResolveSheet visible={resolving.visible} opener={resolving.opener} onResolve={resolve} onClose={() => setResolving({ visible: false })} />
          <IssueFormSheet visible={editing} issue={issue} opener={editRef} onClose={() => setEditing(false)} />
        </>
      ) : null}
    </>
  );
}
