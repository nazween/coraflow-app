import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { formatDateTime } from '@/features/datetime';
import { ApprovalRoute, FactsCard, ModalDetail, PersonHeader, type Fact, type Person } from '@/features/workflow';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  OfflineBanner,
  Row,
  Section,
  SkeletonRow,
  confirm,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { ManageSheet } from '../components/ManageSheet';
import { PROGRESS_ICONS, describeProgressStep, priorityLook, progressSteps, statusLook } from '../format';
import { LIST_ROUTE, isForbiddenError, isNotFoundError, useGoBack, useRequest } from '../hooks';
import { sendCancel, sendUpdate, useBindBuggyClient } from '../outbox';
import type { BuggyRequest, UpdateBody } from '../types';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The request shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this request isn't saved on this phone yet. It shows when you are back online.";
export const MISSING_TITLE = "We couldn't find that request";
export const MISSING_MESSAGE = 'It may have been cancelled.';

export interface RequestDetailScreenProps {
  /** The request id from the route, or null when the route's parameter is not a number. */
  id: number | null;
  /** Closes the detail. Default: back, or the list. */
  onClose?: () => void;
}

function factsOf(request: BuggyRequest): Fact[] {
  const facts: Fact[] = [];
  if (request.department?.trim()) facts.push({ label: 'Department', value: request.department.trim() });
  if (request.location?.trim()) facts.push({ label: 'Location', value: request.location.trim(), icon: 'pin' });
  facts.push({ label: 'Reason', value: request.reason.trim() });
  facts.push({ label: 'Priority', value: priorityLook(request).label, icon: priorityLook(request).icon });
  const asked = formatDateTime(request.created_at);
  if (asked) facts.push({ label: 'Asked', value: asked });
  if (request.assigned_to?.name.trim()) facts.push({ label: 'Assigned to', value: request.assigned_to.name.trim(), icon: 'me' });
  if (request.notes?.trim()) facts.push({ label: 'Notes', value: request.notes.trim() });
  const finished = formatDateTime(request.completed_at);
  if (finished) facts.push({ label: 'Completed', value: finished });
  return facts;
}

/**
 * One maintenance request as a full-screen modal (BUG-03): who asked, the department, where, why and how urgent, the progress line
 * (Pending, Assigned, In progress, Completed; a cancelled request ends in a "Cancelled" step), the assignee and the notes.
 *  - "Cancel request" shows when the record says `can.cancel`; it asks first, and the request shows as cancelled at once and comes
 *    back with the server's sentence if the server refuses (409: it is already being worked on).
 *  - "Update request" shows when the record says `can.manage` (the maintenance team and Admins): the manager's sheet.
 * It opens at once with what the list row already knew.
 */
export function RequestDetailScreen({ id, onClose }: RequestDetailScreenProps) {
  const client = useBindBuggyClient();
  const { space } = useTheme();
  const goBack = useGoBack(LIST_ROUTE);
  const close = onClose ?? goBack;
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const allowed = useCan('buggy.access');
  const query = useRequest(allowed ? id : null);
  const [managing, setManaging] = useState(false);
  const updateRef = useRef<View>(null);

  const frame = (content: React.ReactNode) => (
    <ModalDetail testID="buggy-detail" title="Maintenance request" closeLabel="Close request" onClose={close}>
      <Group>{content}</Group>
    </ModalDetail>
  );

  if (!allowed) return frame(<ForbiddenState testID="buggy-detail-forbidden" />);
  if (id === null) return frame(<EmptyState testID="buggy-detail-missing" icon="buggy" title={MISSING_TITLE} message={MISSING_MESSAGE} />);

  // A 403 or a 404 is final even when a copy of the request is cached: a copy with its buttons must not be shown as if it were live.
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="buggy-detail-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) {
    return frame(<EmptyState testID="buggy-detail-missing" icon="buggy" title={MISSING_TITLE} message={MISSING_MESSAGE} />);
  }

  const page = query.data;
  if (page === undefined) {
    if (query.isError) {
      return frame(
        <ErrorState testID="buggy-detail-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />,
      );
    }
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="buggy-detail-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />,
      );
    }
    return frame(<SkeletonRow testID="buggy-detail-skeleton" count={3} leading="circle" card />);
  }

  const request = page.data;

  const cancel = async () => {
    const confirmed = await confirm({
      title: 'Cancel this request?',
      message: 'The maintenance team will not work on it, and your department can ask again.',
      confirmLabel: 'Yes, cancel it',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!confirmed) return;
    await sendCancel(client, request);
  };

  const save = async (body: UpdateBody, assignee: Person | null) => {
    setManaging(false);
    await sendUpdate(client, request, body, assignee);
  };

  return (
    <>
      <ModalDetail
        testID="buggy-detail"
        title="Maintenance request"
        closeLabel="Close request"
        onClose={close}
        onRefresh={() => query.refetch()}
      >
        {!online ? (
          <Group style={{ marginBottom: space.md }}>
            <OfflineBanner testID="buggy-detail-offline-banner" status="offline" />
          </Group>
        ) : null}

        <PersonHeader person={request.requester} status={statusLook(request)} />

        <FactsCard facts={factsOf(request)} />

        <Group>
          <Section title="Progress" variant="small">
            <ApprovalRoute
              testID="buggy-progress"
              steps={progressSteps(request)}
              icons={PROGRESS_ICONS}
              describeStep={describeProgressStep}
              style={{ marginHorizontal: 0, marginBottom: 0 }}
            />
          </Section>
        </Group>

        {request.can.manage || request.can.cancel ? (
          <Group>
            <Card>
              {request.can.manage ? (
                <Row
                  ref={updateRef}
                  testID="buggy-update"
                  icon="pencil"
                  iconTone="sky"
                  title="Update request"
                  accessibilityHint="Change the status, who it is assigned to, or the notes"
                  onPress={() => setManaging(true)}
                />
              ) : null}
              {request.can.cancel ? (
                <Row testID="buggy-cancel" title="Cancel request" destructive chevron={false} onPress={() => void cancel()} />
              ) : null}
            </Card>
          </Group>
        ) : null}
        <View style={{ height: space.sm }} />
      </ModalDetail>

      {request.can.manage ? (
        <ManageSheet
          visible={managing}
          onClose={() => setManaging(false)}
          request={request}
          assignees={request.assignees}
          onSubmit={(body, assignee) => void save(body, assignee)}
          opener={updateRef}
        />
      ) : null}
    </>
  );
}
