import React, { useCallback, useMemo, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Animated from 'react-native-reanimated';

import { todayYmd } from '@/features/datetime/mvt';
import { isApiError } from '@/lib/api';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  NavBar,
  Screen,
  SearchField,
  SkeletonRow,
  Text,
  useScreenScroll,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { DateStepper } from '../components/DateStepper';
import { DevicesRow } from '../components/DevicesRow';
import { GuestRow } from '../components/GuestRow';
import { GuestSheet, type PhotosState } from '../components/GuestSheet';
import { OccupancyCard } from '../components/OccupancyCard';
import { PrivacyCover } from '../components/PrivacyCover';
import { MESSAGE_UPSTREAM_TITLE, isUpstreamDown, refusalOf } from '../errors';
import { guestCount } from '../format';
import {
  useAppActive,
  useBlockScreenCapture,
  useDropGuestDataOnUnmount,
  useGuests,
  useOccupancy,
  usePhotoRecords,
  useReturnOnRefusal,
} from '../hooks';
import { leave } from '../navigation';
import { buildPhotoIndex, groupByRoom, inHouseOn, searchRooms, type RoomGroup } from '../schemas';

/** FlashList wrapped for Reanimated, so the NavBar can follow its scroll (`<Screen scroll="list">`). */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

export interface GuestsScreenProps {
  /** The signed-in person's staff ID: where the device secret is kept. */
  staffId: string | null;
}

/**
 * Guests (GID-01 to GID-03): the people in the house on a day, with the occupancy, a search by name or room, and a sheet with
 * each guest's ID photo. Reached only with an approved phone.
 *
 * Treat every byte as private. The queries have `gcTime: 0` and `persist: false` and are removed from memory when this screen
 * unmounts; screenshots are blocked; a solid cover hides the screen whenever the app is not active; photos are loaded by
 * expo-image with `cachePolicy="none"`; nothing here logs. A 403 that says the phone is pending or revoked sends the entry screen
 * back to the matching state, and a 502 says that Guest ID is not answering, with "Try again".
 */
export function GuestsScreen({ staffId }: GuestsScreenProps) {
  useBlockScreenCapture();
  useDropGuestDataOnUnmount();
  const active = useAppActive();
  const { space } = useTheme();

  const [date, setDate] = useState(() => todayYmd());
  const [search, setSearch] = useState('');
  // The room of the sheet stays after the sheet closes, so the content does not vanish during the sheet's exit.
  const [opened, setOpened] = useState<RoomGroup | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The photo records are the whole remote photo list: asked for when the first sheet is opened, then kept until this screen goes.
  const [photosWanted, setPhotosWanted] = useState(false);
  const rowRefs = useRef(new Map<string, View | null>());
  const openedFrom = useRef<string | null>(null);

  const guests = useGuests(staffId, date, true);
  const occupancy = useOccupancy(staffId, date, true);
  const photos = usePhotoRecords(staffId, photosWanted);
  useReturnOnRefusal(guests.error, occupancy.error, photos.error);

  const rooms = useMemo(
    () => (guests.data ? groupByRoom(inHouseOn(guests.data, date, todayYmd())) : undefined),
    [guests.data, date],
  );
  const shown = useMemo(() => (rooms ? searchRooms(rooms, search) : undefined), [rooms, search]);
  const index = useMemo(() => (photos.data ? buildPhotoIndex(photos.data, date) : null), [photos.data, date]);
  const photosState: PhotosState = photos.isError ? 'failed' : photos.data ? 'ready' : 'loading';

  const refetchAll = useCallback(async () => {
    await Promise.all([guests.refetch(), occupancy.refetch()]);
  }, [guests, occupancy]);

  const open = useCallback((room: RoomGroup) => {
    openedFrom.current = room.key;
    setOpened(room);
    setSheetOpen(true);
    setPhotosWanted(true);
  }, []);

  // Where focus returns when the sheet closes: the row of the room that was opened, looked up when it is needed.
  const opener = useMemo(
    () => ({
      get current() {
        return openedFrom.current !== null ? (rowRefs.current.get(openedFrom.current) ?? null) : null;
      },
    }),
    [],
  );

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      <DevicesRow />
      <View style={{ paddingHorizontal: space.gutter, gap: space.md }}>
        <DateStepper
          value={date}
          onChange={(next) => {
            setDate(next);
            setSearch('');
          }}
        />
        <OccupancyCard occupancy={occupancy.data} loading={occupancy.isPending && occupancy.fetchStatus !== 'idle'} failed={occupancy.isError} />
        <SearchField
          testID="guest-id-search"
          value={search}
          onChange={setSearch}
          placeholder="Search by name or room"
          style={{ paddingHorizontal: 0, paddingBottom: 0 }}
        />
        {shown !== undefined && rooms !== undefined ? (
          <Text role="caption" tone="muted" testID="guest-id-count" accessibilityLiveRegion="polite">
            {search.trim() === ''
              ? `${rooms.length === 1 ? '1 room' : `${rooms.length} rooms`} · ${guestCount(rooms.reduce((sum, room) => sum + room.guests.length, 0))}`
              : `${shown.length === 1 ? '1 room' : `${shown.length} rooms`} match`}
          </Text>
        ) : null}
      </View>
    </View>
  );

  const forbidden = isApiError(guests.error) && guests.error.status === 403 && refusalOf(guests.error) === null;

  let state: React.ReactElement | null = null;
  if (forbidden) {
    state = <ForbiddenState testID="guest-id-forbidden" />;
  } else if (shown === undefined && guests.isError) {
    state = isUpstreamDown(guests.error) ? (
      <ErrorState
        testID="guest-id-upstream"
        title={MESSAGE_UPSTREAM_TITLE}
        message="The guest system did not answer. Try again in a moment."
        onRetry={() => void refetchAll()}
        retrying={guests.isFetching}
      />
    ) : (
      <ErrorState
        testID="guest-id-error"
        title="Couldn't load the guests"
        error={guests.error as ErrorLike}
        onRetry={() => void refetchAll()}
        retrying={guests.isFetching}
      />
    );
  } else if (shown === undefined && guests.fetchStatus === 'paused') {
    // Offline with nothing to show: the query waits for a connection, so say so instead of a skeleton that never ends.
    state = (
      <ErrorState
        testID="guest-id-offline"
        title="Couldn't load the guests"
        error={{ code: 'network', status: 0 }}
        onRetry={() => void refetchAll()}
        retrying={false}
      />
    );
  } else if (shown === undefined) {
    state = <SkeletonRow testID="guest-id-loading" count={6} lines={2} card />;
  } else if (shown.length === 0) {
    state =
      search.trim() === '' ? (
        <EmptyState testID="guest-id-empty" icon="bed" tone="fill" title="No guests in the house" message="Nobody is listed as in the house on this day." />
      ) : (
        <EmptyState testID="guest-id-no-match" icon="search" tone="fill" title="No match" message="No guest or room matches your search." />
      );
  }

  return (
    <View style={{ flex: 1 }} testID="guest-id-guests-screen">
      <Screen scroll="list" navBar={<NavBar title="Guest ID" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}>
        <GuestList
          rooms={forbidden ? [] : (shown ?? [])}
          header={header}
          state={state}
          refreshing={guests.isRefetching}
          onRefresh={() => void refetchAll()}
          onOpen={open}
          rowRefs={rowRefs}
        />
      </Screen>

      <GuestSheet
        visible={sheetOpen}
        room={opened}
        date={date}
        photos={photosState}
        index={index}
        staffId={staffId}
        opener={opener}
        onClose={() => setSheetOpen(false)}
        onRetryPhotos={() => void photos.refetch()}
      />

      <PrivacyCover covered={!active} />
    </View>
  );
}

interface GuestListProps {
  rooms: RoomGroup[];
  header: React.ReactElement;
  state: React.ReactElement | null;
  refreshing: boolean;
  onRefresh: () => void;
  onOpen: (room: RoomGroup) => void;
  rowRefs: React.RefObject<Map<string, View | null>>;
}

function GuestList({ rooms, header, state, refreshing, onRefresh, onOpen, rowRefs }: GuestListProps) {
  const { color, space } = useTheme();
  const screen = useScreenScroll();
  const inset = screen?.contentInset;
  const List = screen ? AnimatedFlashList : FlashList;

  return (
    <List<RoomGroup>
      testID="guest-id-list"
      data={rooms}
      keyExtractor={(room) => room.key}
      renderItem={({ item }) => (
        <View style={{ paddingHorizontal: space.gutter, paddingBottom: space.sm }}>
          <Card>
            <GuestRow
              ref={(node) => {
                if (node) rowRefs.current.set(item.key, node);
                else rowRefs.current.delete(item.key);
              }}
              testID={`guest-row-${item.key}`}
              room={item}
              onPress={onOpen}
            />
          </Card>
        </View>
      )}
      ListHeaderComponent={header}
      ListEmptyComponent={state ? <View style={{ paddingHorizontal: space.gutter }}>{state}</View> : null}
      onScroll={screen?.scrollHandler as never}
      scrollEventThrottle={screen ? 16 : undefined}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: inset?.top ?? 0, paddingBottom: (inset?.bottom ?? 0) + space.xl }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={color.muted}
          colors={[color.skyInk]}
          progressViewOffset={screen?.navHeight}
        />
      }
    />
  );
}

