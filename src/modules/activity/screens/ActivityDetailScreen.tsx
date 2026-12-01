import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { FactsCard, type Fact } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  NavBar,
  OfflineBanner,
  Pill,
  Screen,
  SkeletonRow,
  Text,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { DetailActionsSlot } from '../components/DetailActionsSlot';
import { MoveSheet } from '../components/MoveSheet';
import { whenText } from '../format';
import {
  ACTIVITY_HOME,
  activityIdParam,
  editRoute,
  isForbiddenError,
  isNotFoundError,
  useActivity,
  useGo,
  useGoBack,
  usePendingCount,
} from '../hooks';
import { isSameSpot } from '../move';
import { requestDelete, requestMove, useBindActivityClient } from '../outbox';
import type { Activity, MoveBody } from '../types';

export interface ActivityDetailScreenProps {
  /** The `[id]` of the route. Anything that is not the digits of an id is not an activity. */
  id: string | string[] | undefined;
}

/**
 * `/m/activity/[id]` (ACT-01 to ACT-03, ACT-05 to ACT-07): one activity. The title, when (all day, or the times in Maldives
 * time), where, the notes, who made it and, when it tracks attendance, the "Attendance is tracked" pill. A person with
 * `activity.manage` also gets Edit, "Move to..." and Delete (after a question). Part 2 adds "Attendance" in the slot under the
 * facts (`slots.ts`). Edit, delete and move are queued while the phone is offline.
 */
export function ActivityDetailScreen({ id: param }: ActivityDetailScreenProps) {
  const { space } = useTheme();
  const client = useBindActivityClient();
  const go = useGo();
  const goBack = useGoBack();
  const online = useIsOnline();
  const pending = usePendingCount();
  const canRead = useCan('activity.access');
  const canManage = useCan('activity.manage');
  const id = activityIdParam(param);
  const query = useActivity(id, canRead);
  const [moving, setMoving] = useState<Activity | null>(null);
  // "Move to..." gives a screen reader's focus back to its button when the sheet closes.
  const moveRef = useRef<View>(null);

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };
  const navBar = <NavBar title="Activity" leading={back} />;
  const banner = !online ? <OfflineBanner testID="activity-detail-offline" status="offline" pendingCount={pending} /> : null;

  if (!canRead) {
    return (
      <Screen testID="activity-detail-screen" navBar={navBar}>
        <ForbiddenState testID="activity-detail-forbidden" />
      </Screen>
    );
  }

  const activity = query.data;
  if (id === null || (query.isError && isNotFoundError(query.error))) {
    return (
      <Screen testID="activity-detail-screen" navBar={navBar}>
        <EmptyState
          testID="activity-detail-not-found"
          title="We can't find that activity"
          message="It may have been deleted."
          icon="sparkle"
          tone="sand"
          action={{ label: 'Back to activities', onPress: () => go(ACTIVITY_HOME) }}
        />
      </Screen>
    );
  }
  if (!activity) {
    let content: React.ReactNode;
    if (query.isError) {
      content = isForbiddenError(query.error) ? (
        <ForbiddenState testID="activity-detail-forbidden" />
      ) : (
        <ErrorState
          testID="activity-detail-error"
          title="Couldn't load this activity"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    } else if (query.fetchStatus === 'paused') {
      content = (
        <ErrorState testID="activity-detail-error" title="Couldn't load this activity" error={{ code: 'network' }} onRetry={() => void query.refetch()} />
      );
    } else {
      content = <SkeletonRow testID="activity-detail-skeleton" count={4} leading="none" card />;
    }
    return (
      <Screen testID="activity-detail-screen" navBar={navBar} onRefresh={() => query.refetch()}>
        {banner}
        {content}
      </Screen>
    );
  }

  const mayManage = canManage && activity.can.manage;
  const facts: Fact[] = [{ key: 'when', label: 'When', value: whenText(activity), icon: activity.is_all_day ? 'cal' : 'clock' }];
  if (activity.location) facts.push({ key: 'where', label: 'Where', value: activity.location, icon: 'pin' });
  if (activity.created_by?.name) facts.push({ key: 'by', label: 'Added by', value: activity.created_by.name, icon: 'me' });

  const remove = async () => {
    const yes = await confirm({
      title: 'Delete this activity?',
      message: 'It is taken off the calendar for everyone. This cannot be undone.',
      confirmLabel: 'Delete activity',
      destructive: true,
    });
    if (!yes) return;
    void requestDelete({ client, activity });
    toast({ message: 'Activity deleted', tone: 'success' });
    goBack();
  };

  const move = (target: Activity, body: MoveBody) => {
    if (isSameSpot(target, body.start)) return;
    void requestMove({ client, activity: target, body });
  };

  return (
    <Screen testID="activity-detail-screen" navBar={navBar} onRefresh={() => query.refetch()}>
      <View style={{ gap: space.md, paddingHorizontal: space.gutter }}>
        {banner}
        <Text role="title" accessibilityRole="header" testID="activity-detail-title">
          {activity.title}
        </Text>
        {activity.track_attendance ? (
          <View style={{ flexDirection: 'row' }}>
            <Pill testID="activity-attendance-pill" icon="calcheck" tone="teal" label="Attendance is tracked" />
          </View>
        ) : null}
      </View>

      <FactsCard testID="activity-facts" facts={facts} style={{ marginTop: space.md }} />

      {activity.description ? (
        <Card padded style={{ marginHorizontal: space.gutter, marginBottom: space.xl }} testID="activity-description">
          <Text role="body" light>
            {activity.description}
          </Text>
        </Card>
      ) : null}

      <DetailActionsSlot activity={activity} />

      {mayManage ? (
        <View testID="activity-manage" style={{ gap: space.sm, paddingHorizontal: space.gutter }}>
          <Button testID="activity-edit" label="Edit" icon="pencil" variant="secondary" block onPress={() => go(editRoute(activity.id))} />
          <View ref={moveRef} collapsable={false}>
            <Button testID="activity-move" label="Move to..." icon="cal" variant="secondary" block onPress={() => setMoving(activity)} />
          </View>
          <Button testID="activity-delete" label="Delete" variant="danger" block onPress={() => void remove()} />
        </View>
      ) : null}

      <MoveSheet activity={moving} onClose={() => setMoving(null)} onMove={move} opener={moveRef} />
    </Screen>
  );
}
