import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { formatTime, nowMvt, toEpochMs } from '@/features/datetime';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  NavBar,
  OfflineBanner,
  Pill,
  Row,
  Screen,
  SkeletonRow,
  Text,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { whenText } from '../../format';
import { activityDetailKey } from '../../keys';
import { activityIdParam, activityRoute, isForbiddenError, isNotFoundError, useActivity, useGoBack, usePendingCount } from '../../hooks';
import { AttendeeSearchSheet } from '../components/AttendeeSearchSheet';
import { useAttendance } from '../hooks';
import { ATTENDANCE_OFF_MESSAGE, bindAttendanceClient, onAttendanceOff, requestMark, requestRemove } from '../outbox';
import { attendeeName, isSending, type Attendee, type Participant } from '../types';

export const NO_ONE_YET = 'No one has been marked present yet.';

/** The server said 409 `attendance_off`: the activity does not track attendance (any more). */
export function isAttendanceOff(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, reason } = error as { status?: unknown; reason?: unknown };
  return status === 409 && reason === 'attendance_off';
}

/** "1 present", "12 present". */
export function presentCount(count: number): string {
  return `${count} present`;
}

export interface AttendanceScreenProps {
  /** The `[id]` of the route. Anything that is not the digits of an id is not an activity. */
  id: string | string[] | undefined;
}

/**
 * `/m/activity/[id]/attendance` (ACT-10 to ACT-12): who was marked present at an activity, newest first, with the count. Everybody
 * who may open the module can read it. A person with `activity.manage` also gets "Mark someone present" (a search of the
 * employees; a tap marks the person and the sheet stays open for the next) and a Remove button on each row, with a question first.
 *
 * Marking is made for a weak signal: the person shows in the list at once with a "Sending" mark, the write waits in the outbox
 * and is sent once, and the same person tapped twice is one row. A refusal takes the row away again and says why.
 */
export function AttendanceScreen({ id: param }: AttendanceScreenProps) {
  const canRead = useCan('activity.access');
  const goBack = useGoBack('/m/activity');
  const id = activityIdParam(param);
  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };
  if (!canRead) {
    return (
      <Screen testID="activity-attendance-screen" navBar={<NavBar title="Attendance" leading={back} />}>
        <ForbiddenState testID="activity-attendance-forbidden" />
      </Screen>
    );
  }
  if (id === null) {
    return (
      <Screen testID="activity-attendance-screen" navBar={<NavBar title="Attendance" leading={back} />}>
        <EmptyState testID="activity-attendance-not-found" title="We can't find that activity" message="It may have been deleted." icon="sparkle" tone="sand" />
      </Screen>
    );
  }
  return <Attendance activityId={id} />;
}

function Attendance({ activityId }: { activityId: number }) {
  const { space } = useTheme();
  const client = useQueryClient();
  const goBack = useGoBack(activityRoute(activityId));
  const online = useIsOnline();
  const pendingWrites = usePendingCount();
  const canManageCap = useCan('activity.manage');

  const query = useAttendance(activityId);
  const activityQuery = useActivity(activityId);
  const activity = activityQuery.data;
  // The record says whether the person may mark; until it has been read the capability decides.
  const canManage = canManageCap && activity?.can.mark_attendance !== false;

  const [searching, setSearching] = useState(false);
  const markRef = useRef<View>(null);
  const leaving = useRef(false);
  // The clock, for the hint before the start: it is read again every 30 seconds, so the hint goes when the activity starts.
  const [now, setNow] = useState(() => toEpochMs(nowMvt()));
  useEffect(() => {
    const timer = setInterval(() => setNow(toEpochMs(nowMvt())), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    bindAttendanceClient(client);
  }, [client]);

  const leave = useCallback(
    (message?: string) => {
      if (leaving.current) return;
      leaving.current = true;
      setSearching(false);
      if (message) toast({ message, tone: 'info' });
      goBack();
    },
    [goBack],
  );

  // A mark was refused because the activity does not track attendance: the outbox said so in a toast, and the screen closes.
  useEffect(() => onAttendanceOff((id) => id === activityId && leave()), [activityId, leave]);
  // The list itself says so: the activity stopped tracking attendance while the screen was open.
  const off = query.isError && isAttendanceOff(query.error);
  useEffect(() => {
    if (!off) return;
    // The activity under this screen may still offer "Attendance": it is read again so the row goes. Only the activity itself
    // (exact key), not the attendance list that just said no.
    void client.invalidateQueries({ queryKey: [...activityDetailKey(activityId)], exact: true });
    leave(ATTENDANCE_OFF_MESSAGE);
  }, [off, leave, client, activityId]);

  const rows = useMemo(() => query.data ?? [], [query.data]);
  const markedIds = useMemo(() => new Set(rows.map((row) => row.employee.id)), [rows]);

  const mark = useCallback((attendee: Attendee) => void requestMark({ client, activityId, attendee }), [client, activityId]);

  const remove = useCallback(
    async (participant: Participant) => {
      const name = attendeeName(participant.employee);
      const yes = await confirm({
        title: 'Remove this mark?',
        message: `${name} will no longer show as present.`,
        confirmLabel: 'Remove',
        destructive: true,
      });
      if (!yes) return;
      void requestRemove({ client, activityId, participant });
    },
    [client, activityId],
  );

  const navBar = (
    <NavBar
      title="Attendance"
      largeTitle
      subtitle={activity ? `${activity.title}, ${whenText(activity)}` : undefined}
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );
  const banner = !online ? <OfflineBanner testID="activity-attendance-offline" status="offline" pendingCount={pendingWrites} /> : null;

  const notStartedYet = activity !== undefined && toEpochMs(activity.start_at) > now;

  let content: React.ReactNode;
  if (query.data === undefined && query.isError && !off) {
    if (isForbiddenError(query.error)) content = <ForbiddenState testID="activity-attendance-forbidden" />;
    else if (isNotFoundError(query.error)) {
      content = <EmptyState testID="activity-attendance-not-found" title="We can't find that activity" message="It may have been deleted." icon="sparkle" tone="sand" />;
    } else {
      content = (
        <ErrorState
          testID="activity-attendance-error"
          title="Couldn't load the attendance"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    }
  } else if (query.data === undefined && query.fetchStatus === 'paused') {
    content = (
      <ErrorState testID="activity-attendance-error" title="Couldn't load the attendance" error={{ code: 'network' }} onRetry={() => void query.refetch()} />
    );
  } else if (query.data === undefined) {
    content = <SkeletonRow testID="activity-attendance-loading" count={4} leading="circle" card />;
  } else if (rows.length === 0) {
    content = (
      <EmptyState
        testID="activity-attendance-empty"
        title={NO_ONE_YET}
        message={canManage ? 'Choose "Mark someone present" to add the first person.' : undefined}
        icon="people"
        tone="fill"
      />
    );
  } else {
    content = (
      <Card testID="activity-attendance-list" separatorInset={72}>
        {rows.map((participant) => {
          const name = attendeeName(participant.employee);
          const time = formatTime(participant.joined_at);
          const sending = isSending(participant);
          const spoken = [name, time === '' ? '' : `marked at ${time}`, sending ? (online ? 'sending' : 'sending, will be sent when you are online') : '']
            .filter((part) => part !== '')
            .join(', ');
          return (
            <Row
              key={participant.id}
              testID={`activity-attendance-row-${participant.employee.id}`}
              separatorInset={72}
              leading={<Avatar name={name} size={44} />}
              title={name}
              subtitle={time === '' ? undefined : `Marked at ${time}`}
              chevron={false}
              accessibilityRole="text"
              accessibilityLabel={spoken}
              trailing={
                sending || canManage ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    {sending ? (
                      <Pill
                        testID={`activity-attendance-sending-${participant.employee.id}`}
                        icon="clock"
                        tone="grey"
                        label="Sending"
                        accessibilityLabel={online ? 'Sending' : 'Sending, will be sent when you are online'}
                      />
                    ) : null}
                    {canManage ? (
                      <Button
                        testID={`activity-attendance-remove-${participant.employee.id}`}
                        label="Remove"
                        size="sm"
                        variant="secondary"
                        accessibilityLabel={`Remove ${name}`}
                        onPress={() => void remove(participant)}
                      />
                    ) : null}
                  </View>
                ) : undefined
              }
            />
          );
        })}
      </Card>
    );
  }

  return (
    <Screen testID="activity-attendance-screen" navBar={navBar} onRefresh={() => query.refetch()}>
      <View style={{ gap: space.md, paddingHorizontal: space.gutter, paddingBottom: space.xxl }}>
        {banner}
        {query.data !== undefined ? (
          <Text role="title2" accessibilityRole="header" accessibilityLiveRegion="polite" testID="activity-attendance-count">
            {presentCount(rows.length)}
          </Text>
        ) : null}
        {canManage ? (
          <View ref={markRef} collapsable={false}>
            <Button testID="activity-attendance-mark" label="Mark someone present" icon="plus" block onPress={() => setSearching(true)} />
          </View>
        ) : null}
        {canManage && notStartedYet ? (
          <Text role="subhead" tone="muted" testID="activity-attendance-not-started">
            People can be marked once the activity has started.
          </Text>
        ) : null}
        {content}
      </View>
      {canManage ? (
        <AttendeeSearchSheet visible={searching} onClose={() => setSearching(false)} markedIds={markedIds} onPick={mark} opener={markRef} />
      ) : null}
    </Screen>
  );
}
