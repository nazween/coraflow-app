import React, { useCallback } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { isApiError } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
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
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { CaptainRow } from '../components/CaptainRow';
import { MyRoomSkeleton } from '../components/MyRoomSkeleton';
import { RoomHero } from '../components/RoomHero';
import { RoomPhotos } from '../components/RoomPhotos';
import { RoommateRow } from '../components/RoommateRow';
import { Rise } from '../components/Rise';
import { MY_ROOM_TITLE, NO_ROOM_MESSAGE, NO_ROOM_TITLE, PHOTOS_NOTE, PHOTOS_TITLE, ROOMMATES_TITLE } from '../format';
import { useMyRoom } from '../hooks';
import { MY_ROOM_ACCESS_CAP } from '../keys';
import type { MyRoom } from '../types';

/** Where "back" goes when nothing is under this screen (a push or a link opened it): the Home tab. */
export const HOME_ROUTE = '/(tabs)/home';

/** Back where the person came from; with nothing under it, to the Home tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace(HOME_ROUTE as never);
}

export interface MyRoomScreenProps {
  /**
   * The clock in epoch milliseconds, which fixes the captain's week (tests pass one). Default: the moment the copy of the room on
   * screen was read, so the week always belongs to the captain the line names.
   */
  now?: number;
}

/**
 * My Room (parity row ACC-14): the person's own staff room. The room large in a hero card, this week's captain (only when the
 * room has one: a room of one or two beds never does), everybody in the room with their marks, the room's photos in a strip that
 * opens full screen, and the room's note. Read only.
 *
 * The room is read when the screen opens, every time it opens again (a tap on an accommodation push opens it), when the screen
 * comes back into focus, when the app returns to the foreground and on a change notice; never on a timer (see `useMyRoom`).
 *
 * Every state is covered: loading (a skeleton with the footprint of the room), no room ("No room assigned yet"), a failed first
 * load ("Couldn't load your room" with Try again), offline (what is saved stays, with a banner that says so; with nothing saved
 * a card that says the phone is offline), and forbidden (no `my_room.access`, or a 403), which hides what was saved too.
 */
export function MyRoomScreen({ now }: MyRoomScreenProps = {}) {
  const { space } = useTheme();
  const allowed = useCan(MY_ROOM_ACCESS_CAP);
  const online = useIsOnline();
  const query = useMyRoom({ enabled: allowed });
  // The week of the captain is the week in which the copy on screen was read (the moment of the last answer), so the line always
  // names the week of the captain it shows: a copy saved on Sunday keeps its week until the room is read again on Monday. Without
  // an answer yet the moment is 0, and no room (so no week) is drawn.
  const clock = now ?? query.dataUpdatedAt;

  const { refetch } = query;
  // `refetch()` ignores `enabled: false`, so without the capability a pull must not reach it. A pull offline starts nothing.
  const onPull = useCallback(() => {
    if (!allowed) return;
    requireOnline(
      () => {
        void refetch({ cancelRefetch: false });
      },
      { toast },
    );
  }, [allowed, refetch]);

  const refused = isApiError(query.error) && query.error.isForbidden();
  // A 403 is final: the person's access was taken away, so what is saved must stop showing too.
  const forbidden = !allowed || refused;
  const room = forbidden ? undefined : query.data?.data;

  const navBar = (
    <NavBar testID="my-room-nav" title={MY_ROOM_TITLE} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />
  );

  let content: React.ReactElement;
  if (forbidden) {
    content = (
      <Group>
        <ForbiddenState testID="my-room-forbidden" action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (room === undefined && query.isError) {
    content = (
      <Group>
        <ErrorState
          testID="my-room-error"
          title="Couldn't load your room"
          error={query.error as ErrorLike}
          onRetry={() => void refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (room === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, and a skeleton that never ends would say nothing.
    content = (
      <Group>
        <EmptyState
          testID="my-room-offline-empty"
          icon="cloud-off"
          tone="fill"
          title="You're offline"
          message="Your room loads as soon as the phone is back online. A room you opened once stays on this phone."
        />
      </Group>
    );
  } else if (room === undefined) {
    content = <MyRoomSkeleton />;
  } else if (room === null) {
    content = (
      <Group>
        <EmptyState testID="my-room-empty" icon="bed" tone="fill" title={NO_ROOM_TITLE} message={NO_ROOM_MESSAGE} />
      </Group>
    );
  } else {
    content = <RoomBlocks room={room} now={clock} />;
  }

  // "Offline · saved 09:12": when this copy was fetched, in Maldives time.
  const savedAt = query.dataUpdatedAt > 0 ? formatTime(query.dataUpdatedAt) : undefined;
  const showBanner = !forbidden && !online && room !== undefined;

  return (
    <Screen testID="my-room-screen" navBar={navBar} onRefresh={onPull} refreshing={query.isRefetching}>
      {showBanner ? (
        <View style={{ paddingHorizontal: space.gutter, paddingTop: space.sm, paddingBottom: space.sm }}>
          <OfflineBanner testID="my-room-offline" status="offline" asOf={savedAt} />
        </View>
      ) : null}
      {content}
    </Screen>
  );
}

interface RoomBlocksProps {
  room: MyRoom;
  /** The clock in epoch milliseconds, which fixes the captain's week. */
  now: number;
}

/**
 * The room itself, as a grouped list that rises in order: the hero, the captain (only when the room has one), the roommates,
 * the photos and the note.
 */
function RoomBlocks({ room, now }: RoomBlocksProps) {
  const photoCount = room.photos.length;
  // The captain block is absent for a room without one, so the blocks after it move up a step.
  const step = room.captain !== null ? 1 : 0;

  return (
    <>
      <Rise index={0}>
        <Group>
          <RoomHero room={room} />
        </Group>
      </Rise>

      {room.captain !== null ? (
        <Rise index={1}>
          <Group testID="my-room-captain-block">
            <CaptainRow captain={room.captain} now={now} />
          </Group>
        </Rise>
      ) : null}

      {room.roommates.length > 0 ? (
        <Rise index={1 + step}>
          <Group testID="my-room-roommates">
            <Section title={ROOMMATES_TITLE}>
              {/* Every row has a 44 pt avatar, so the lines between them start after it. */}
              <Card separatorInset={72}>
                {room.roommates.map((mate, index) => (
                  <RoommateRow key={index} mate={mate} index={index} />
                ))}
              </Card>
            </Section>
          </Group>
        </Rise>
      ) : null}

      <Rise index={2 + step}>
        <Group footer={photoCount > 0 ? PHOTOS_NOTE : undefined}>
          <Section title={PHOTOS_TITLE} aside={photoCount > 0 ? String(photoCount) : undefined}>
            <RoomPhotos photos={room.photos} now={now} />
          </Section>
        </Group>
      </Rise>

      {room.notes !== null ? (
        <Rise index={3 + step}>
          <Group>
            <Card>
              <Row testID="my-room-notes" icon="clip" title={room.notes} accessibilityLabel={`Room note. ${room.notes}`} />
            </Card>
          </Group>
        </Rise>
      ) : null}
    </>
  );
}
