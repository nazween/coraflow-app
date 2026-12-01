import React, { useCallback, useRef } from 'react';
import { View, type ScrollView } from 'react-native';

import { FactsCard, type Fact } from '@/features/workflow';
import { useIsSharedDevice, useMe } from '@/lib/auth';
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
  Skeleton,
  SkeletonRow,
  Text,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { CommentComposer } from '../components/CommentComposer';
import { CommentThread } from '../components/CommentThread';
import { DetailFrame } from '../components/DetailFrame';
import { PersonRow } from '../components/PersonRow';
import { OverduePill, PriorityPill, TaskStatusPill } from '../components/PriorityPill';
import { PhotoPager } from '../components/PhotoPager';
import { StateFrame } from '../components/StateFrame';
import { StatusChips } from '../components/StatusChips';
import { dayFact, dueNote } from '../format';
import {
  HUB_ROUTE,
  editRoute,
  isForbiddenError,
  isNotFoundError,
  useComments,
  useGoBack,
  useOpen,
  usePendingComments,
  useTask,
  type PendingItem,
} from '../hooks';
import {
  dismissEntry,
  resendComment,
  sendComment,
  sendCommentRemove,
  sendDelete,
  useBindTaskClient,
  useStatusChange,
} from '../outbox';
import { forgetRejection } from '../rejections';
import type { TaskComment, TaskDetail } from '../types';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The task shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this task isn't saved on this phone yet. It shows when you are back online.";
export const OFFLINE_COMMENTS_MESSAGE = "You're offline. The comments show when you are back online.";
export const MISSING_TITLE = "We couldn't find that task";
export const MISSING_MESSAGE = 'It may have been deleted, or it may not be one of yours.';

export interface TaskDetailScreenProps {
  /** The task id from the route, or null when the route's parameter is not a number. */
  id: number | null;
  /** Closes the detail. Default: back, or the list. */
  onClose?: () => void;
}

function factsOf(task: TaskDetail): Fact[] {
  const note = dueNote(task);
  const due = dayFact(task.due_date);
  return [
    { label: 'Starts', value: dayFact(task.start_date), icon: 'cal' },
    { label: 'Due', value: note === '' ? due : `${due} · ${note}`, icon: 'clock' },
  ];
}

/**
 * One task (TASK-02 and TASK-04 to TASK-08): the title with its priority, status and "Overdue" marks, the days, who gave it and
 * who got it, the notes, the photos of an audit task in a pager, the status chips (only when the server says the person may change
 * the status), Edit and Delete (by what the record allows) and the thread of comments with a box pinned above the keyboard.
 *
 * A tap on a status chip changes it at once with a toast "Marked as completed · Undo" for 5 seconds; the change is sent after that,
 * from the outbox, and Undo means it is never sent. A comment is sent from the outbox too: it shows as "Sending" and, if the server
 * refuses it, stays with "Not sent. Tap to try again.".
 *
 * It opens at once with what the list row already knew. A task the person has no part in is not found (the server answers 404).
 */
export function TaskDetailScreen({ id, onClose }: TaskDetailScreenProps) {
  const client = useBindTaskClient();
  const { space } = useTheme();
  const goBack = useGoBack(HUB_ROUTE);
  const close = onClose ?? goBack;
  const open = useOpen();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const me = useMe();
  const allowed = useCan('task.access');
  const scrollRef = useRef<ScrollView>(null);
  const query = useTask(allowed ? id : null);
  const task = query.data?.data;
  const canComment = task?.can.comment === true;
  const thread = useComments(id, allowed && canComment);
  const pending = usePendingComments(id);
  const changeStatus = useStatusChange(me?.user.staff_id);

  const scrollToEnd = useCallback(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
  }, []);

  const frame = (content: React.ReactNode, testID = 'task-detail-state') => (
    <StateFrame title="Task" onBack={close} testID={testID}>
      {content}
    </StateFrame>
  );

  if (!allowed) return frame(<ForbiddenState testID="task-detail-forbidden" />);
  if (id === null) return frame(<EmptyState testID="task-detail-missing" icon="tasks" title={MISSING_TITLE} message={MISSING_MESSAGE} />);

  // A 403 or a 404 is final even when a copy of the task is cached: it was deleted, or the person may not see it, so an old copy
  // (with its Edit and Delete rows) must not be shown as if it were live.
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="task-detail-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) {
    return frame(<EmptyState testID="task-detail-missing" icon="tasks" title={MISSING_TITLE} message={MISSING_MESSAGE} />);
  }

  if (query.data === undefined || task === undefined) {
    if (query.isError) {
      return frame(
        <ErrorState testID="task-detail-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />,
      );
    }
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="task-detail-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />,
      );
    }
    return frame(<SkeletonRow testID="task-detail-skeleton" count={3} leading="circle" card />);
  }

  // The row the list knew is shown at once; its notes and photos are not here until the task itself has been read.
  const loadingMore = query.isPlaceholderData;

  const meStaffId = me?.user.staff_id;
  const myName: { id: number | null; staff_id: string; name: string; avatar_url?: string | null } | null = me
    ? { id: me.user.id, staff_id: me.user.staff_id, name: me.user.name, avatar_url: me.user.avatar_url }
    : null;

  const deleteTask = async () => {
    const confirmed = await confirm({
      title: 'Delete this task?',
      message: 'The task and its comments are removed for everyone.',
      confirmLabel: 'Delete',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!confirmed) return;
    if (await sendDelete(client, task, meStaffId)) {
      toast({ message: 'Task deleted' });
      close();
    }
  };

  const deleteComment = async (comment: TaskComment) => {
    const confirmed = await confirm({
      title: 'Delete this comment?',
      message: 'It is removed for everyone on this task.',
      confirmLabel: 'Delete',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (confirmed) await sendCommentRemove(client, task.id, comment);
  };

  const discardComment = async (item: PendingItem) => {
    const confirmed = await confirm({
      title: 'Throw this comment away?',
      message: "It wasn't sent, so nobody has seen it.",
      confirmLabel: 'Throw away',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!confirmed) return;
    forgetRejection(item.entry.id);
    await dismissEntry(item.entry.id);
  };

  const send = async (body: string) => {
    const entry = await sendComment(client, task.id, body);
    if (entry === null) return false;
    scrollToEnd();
    return true;
  };

  const comments = thread.data ?? [];
  const threadFailed = thread.isError && thread.data === undefined;

  return (
    <DetailFrame
      testID="task-detail"
      title="Task"
      onBack={close}
      scrollRef={scrollRef}
      onRefresh={() => Promise.all([query.refetch(), canComment ? thread.refetch() : undefined])}
      footer={canComment ? <CommentComposer onSend={send} /> : undefined}
    >
      {!online ? (
        <Group style={{ marginBottom: space.md }}>
          <OfflineBanner testID="task-detail-offline-banner" status="offline" />
        </Group>
      ) : null}

      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.sm }}>
        <Text role="title" tone="lagoon" accessibilityRole="header" testID="task-title">
          {task.title}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          <PriorityPill priority={task.priority} />
          <TaskStatusPill status={task.status} />
          {task.overdue ? <OverduePill /> : null}
        </View>
      </View>

      <FactsCard facts={factsOf(task)} style={{ marginHorizontal: space.gutter, marginBottom: space.md }} />

      <Group style={{ marginBottom: space.md }}>
        <Card separatorInset={72}>
          <PersonRow testID="task-assigned-by" label="Assigned by" person={task.assigned_by} />
          <PersonRow testID="task-assigned-to" label="Assigned to" person={task.assigned_to} />
        </Card>
      </Group>

      {loadingMore ? (
        <Group>
          <Skeleton testID="task-notes-skeleton" width="100%" height={48} />
        </Group>
      ) : task.notes ? (
        <Group>
          <Section title="Notes" variant="small">
            <Card padded>
              <Text role="body" selectable testID="task-notes">
                {task.notes}
              </Text>
            </Card>
          </Section>
        </Group>
      ) : null}

      {task.is_audit && task.photos.length > 0 ? (
        <View style={{ marginBottom: space.xxl }}>
          <Group style={{ marginBottom: space.sm }}>
            <Section title="Photos" variant="small" />
          </Group>
          <PhotoPager photos={task.photos} />
        </View>
      ) : null}

      {task.can.status ? (
        <Group>
          <Section title="Status" variant="small">
            <StatusChips status={task.status} onChange={(status) => void changeStatus(task, status)} />
          </Section>
        </Group>
      ) : null}

      {task.can.edit || task.can.delete ? (
        <Group>
          <Card>
            {task.can.edit ? (
              <Row
                testID="task-edit"
                icon="pencil"
                iconTone="sky"
                title="Edit task"
                accessibilityHint="Change the title, the person, the days, the priority or the notes"
                onPress={() => open(editRoute(task.id))}
              />
            ) : null}
            {task.can.delete ? <Row testID="task-delete" title="Delete task" destructive chevron={false} onPress={() => void deleteTask()} /> : null}
          </Card>
        </Group>
      ) : null}

      {task.can.comment ? (
        <Group style={{ marginBottom: space.lg }}>
          <Section title="Comments" aside={task.comments_count > 0 ? String(task.comments_count) : undefined}>
            {threadFailed ? (
              <ErrorState
                testID="task-comments-error"
                title="Couldn't load the comments"
                error={thread.error as ErrorLike}
                onRetry={() => void thread.refetch()}
                retrying={thread.isRefetching}
              />
            ) : thread.data === undefined && pending.length === 0 && (!online || thread.fetchStatus === 'paused') ? (
              // The thread is not on the phone and cannot be read now: a skeleton would never end.
              <EmptyState testID="task-comments-offline" icon="cloud-off" tone="fill" title="No connection" message={OFFLINE_COMMENTS_MESSAGE} />
            ) : thread.data === undefined && pending.length === 0 ? (
              <SkeletonRow testID="task-comments-skeleton" count={2} leading="circle" card />
            ) : (
              <CommentThread
                comments={comments}
                pending={pending}
                me={myName}
                onDelete={(comment) => void deleteComment(comment)}
                onRetry={(item) => void resendComment(client, item.entry)}
                onDiscard={(item) => void discardComment(item)}
              />
            )}
          </Section>
        </Group>
      ) : null}
    </DetailFrame>
  );
}
