import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { isApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import {
  Banner,
  EmptyState,
  ErrorState,
  ForbiddenState,
  NavBar,
  OfflineBanner,
  ProgressBar,
  Screen,
  SkeletonRow,
  Text,
  useTheme,
} from '@/ui';

import { dismissRejection, useRejections } from '../rejections';
import type { Slot } from '../schemas';
import { useRooms } from './hooks';
import { ReminderBanner, stillToLog } from './ReminderBanner';
import { RoomCard } from './RoomCard';
import { ServiceSwitch } from './ServiceSwitch';

export const ADMIN_ROUTE = '/m/hk/admin';
export const MINIBAR_ROUTE = '/m/hk/minibar';
export const HOME_ROUTE = '/(tabs)/home';

/** Back where the person came from, or Home when the screen was opened from a link or a push. */
export function goBack(): void {
  if (router.canGoBack()) router.back();
  else router.replace(HOME_ROUTE as never);
}

export interface MyRoomsScreenProps {
  /** `?remind=morning|evening`: the screen was opened from a log reminder. */
  remind?: Slot | null;
}

/** The two kinds of write that are not the attendant's rooms (their refusals are for the Minibar screens and the note field). */
const NOT_ROOM_KINDS = ['note.add', 'minibar.save', 'minibar.second'] as const;

/**
 * My rooms (HK-01 to HK-06, mockup phone 6): the large title, the service switch (Morning, Evening: a closed service shows the server's
 * reason and its actions are off), a progress bar (rooms done of rooms) and one card per allocated room, one open at a time.
 *
 * Opened with `?remind=` it shows the reminder banner and outlines the rooms the server lists. Every state is covered: loading (a
 * skeleton with the footprint of the cards), an empty list (no rooms yet, or the TV board's room list could not be read), an error with
 * "Try again", offline (what is cached stays, with the global-style banner counting the changes waiting on the phone) and forbidden.
 *
 * Rooms are read when the screen opens, when it comes back into focus and on a change notice, never on a polling timer; the one timer
 * is set for the moment the service window is known to change (16:00, the morning lock, the end of the day, midnight: see
 * `useServiceBoundaryRefresh`). The notes of the open card are read every minute (see `useRoomNotes`).
 */
export function MyRoomsScreen({ remind = null }: MyRoomsScreenProps) {
  const { space } = useTheme();
  const online = useIsOnline();
  // The banner counts everything this person's phone is holding back, from every app, like the shell's own banner; the rooms are laid
  // over the housekeeping writes only (`useRooms`).
  const { pending: queued } = useOutbox();
  const { query, data } = useRooms(remind);
  const refused = useRejections({ except: NOT_ROOM_KINDS });
  const [picked, setPicked] = useState<Slot | null>(null);
  const [openRoom, setOpenRoom] = useState<string | null>(null);

  // A 403 is final whatever is cached: the person is an admin or a Minibar attendant now, or has lost the right. The rooms they read
  // before (they are kept for a day) are not theirs to work any more, and every tap would only be refused.
  const error = query.error;
  const refused403 = isApiError(error) && error.status === 403;

  const slot: Slot = picked ?? data?.remind?.slot ?? data?.service.slot ?? 'morning';
  const navBar = (
    <NavBar
      testID="hk-nav"
      title="My rooms"
      largeTitle
      subtitle={data?.service.date && !refused403 ? formatDate(data.service.date, { weekday: true, year: 'never' }) : undefined}
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );

  const banner = !online ? (
    <OfflineBanner testID="hk-offline" status="offline" pendingCount={queued} />
  ) : queued > 0 ? (
    <OfflineBanner testID="hk-syncing" status="syncing" pendingCount={queued} />
  ) : null;

  if (!data || refused403) {
    if (isApiError(error) && error.status === 403) {
      const toAdmin = error.reason === 'use_admin';
      const toMinibar = error.reason === 'minibar_only';
      return (
        <Screen testID="hk-screen" navBar={navBar}>
          <ForbiddenState
            testID="hk-forbidden"
            message={toAdmin ? 'Housekeeping admins use the admin board.' : toMinibar ? 'Your job is the Minibar.' : undefined}
            action={
              toAdmin
                ? { label: 'Open the admin board', onPress: () => router.replace(ADMIN_ROUTE as never) }
                : toMinibar
                  ? { label: 'Open the Minibar', onPress: () => router.replace(MINIBAR_ROUTE as never) }
                  : { label: 'Go back', onPress: goBack }
            }
          />
        </Screen>
      );
    }
    return (
      <Screen testID="hk-screen" navBar={navBar} onRefresh={() => query.refetch()}>
        <View style={{ gap: space.md }}>
          {banner}
          {query.isError ? (
            <ErrorState testID="hk-error" title="Couldn't load your rooms" error={error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          ) : query.fetchStatus === 'paused' ? (
            <EmptyState
              testID="hk-offline-empty"
              icon="cloud-off"
              title="You're offline"
              message="Your rooms load as soon as the phone is back online. What you open once stays on the phone."
            />
          ) : (
            <View testID="hk-loading">
              <SkeletonRow count={4} card lines={2} accessibilityLabel="Loading your rooms" />
            </View>
          )}
        </View>
      </Screen>
    );
  }

  const rooms = data.rooms;
  const done = rooms.filter((room) => room.visits[slot]?.state === 'completed').length;
  const inProgress = rooms.filter((room) => room.visits[slot]?.state === 'draft').length;
  const reminder = data.remind ? stillToLog(data.remind, rooms) : null;
  const reminded = new Set(reminder && reminder.slot === slot ? reminder.rooms : []);

  return (
    <Screen testID="hk-screen" navBar={navBar} onRefresh={() => query.refetch()}>
      <View style={{ gap: space.md }}>
        {banner}
        {refused.map((item) => (
          <Banner
            key={item.id}
            testID={`hk-refused-${item.id}`}
            tone="danger"
            title={item.room_no ? `Room ${item.room_no} was not changed` : 'A change was not saved'}
            message={item.message}
            action={{ label: 'Dismiss', onPress: () => dismissRejection(item.id) }}
          />
        ))}
        {reminder ? <ReminderBanner remind={reminder} /> : null}
        <ServiceSwitch slot={slot} service={data.service} onChange={setPicked} />

        {rooms.length > 0 ? (
          <View testID="hk-progress" style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md }}>
              <Text role="callout" tone="lagoon" tabular>
                {`${done} of ${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} done`}
              </Text>
              <Text role="subhead" tone="muted">
                {inProgress > 0 ? `${inProgress} in progress` : 'None in progress'}
              </Text>
            </View>
            <ProgressBar value={done / rooms.length} accessibilityLabel="Rooms done" valueText={`${done} of ${rooms.length} rooms`} />
          </View>
        ) : null}

        {rooms.length === 0 ? (
          data.allocation_error ? (
            <ErrorState
              testID="hk-allocation-error"
              title="Couldn't read your room list"
              message="The room list from the TV board isn't available right now. Your rooms will show here as soon as it is."
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          ) : (
            <EmptyState
              testID="hk-empty"
              icon="hk"
              title="No rooms assigned yet"
              message="When a supervisor gives you rooms on the TV board, they show here."
            />
          )
        ) : (
          <View testID="hk-list" style={{ gap: space.md }}>
            {rooms.map((room) => (
              <RoomCard
                key={room.room_no}
                room={room}
                slot={slot}
                data={data}
                open={openRoom === room.room_no}
                onToggle={() => setOpenRoom(openRoom === room.room_no ? null : room.room_no)}
                reminded={reminded.has(room.room_no)}
                roomsUpdatedAt={query.dataUpdatedAt}
              />
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}
