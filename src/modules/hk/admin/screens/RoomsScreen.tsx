import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { StaffPicker, type Person, type StaffSearch } from '@/features/opskit';

import { Banner, Card, ChipGroup, EmptyState, Group, NavBar, Row, Section, SkeletonRow, useTheme } from '@/ui';

import { BoardRoomCard } from '../components/BoardRoomCard';
import { AdminBoard, BACK } from '../components/AdminScreen';
import { useAdminAllowed, useRoomsBoard } from '../hooks';
import { open, visitRoute } from '../navigation';
import { STATUS_FILTERS, attendantOptions, attendantPeople, filterRooms, statusFilterOf, type RoomsBoard, type StatusFilter } from '../schemas';

export interface RoomsScreenProps {
  /** `?status=`: one of the status filters (the dashboard's count cards send it). Anything else, or nothing, is every room. */
  status?: string | string[] | null;
}

/** The first choice of the attendant picker: no attendant at all. */
const EVERYONE: Person = { id: 0, staff_id: '', name: 'Everyone', department: null, avatar_url: null };

function RoomsContent({ board, initialStatus }: { board: RoomsBoard; initialStatus: StatusFilter }) {
  const { space } = useTheme();
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [attendant, setAttendant] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [openRoom, setOpenRoom] = useState<string | null>(null);
  const attendantRef = useRef<View>(null);

  const people = useMemo(() => attendantPeople(board.rooms, board.allocation), [board.rooms, board.allocation]);
  const search: StaffSearch = (text) => {
    const term = text.trim().toLowerCase();
    return Promise.resolve([EVERYONE, ...people].filter((person) => person.name.toLowerCase().includes(term) || person.staff_id.toLowerCase().includes(term)));
  };
  const clearAttendant = () => setAttendant(null);
  // The counts follow the attendant: how many of this attendant's rooms have each status.
  const counts = Object.fromEntries(STATUS_FILTERS.map(({ value }) => [value, filterRooms(board.rooms, { status: value, attendant }, board.allocation).length]));
  const shown = filterRooms(board.rooms, { status, attendant }, board.allocation);
  const clear = () => {
    setStatus('all');
    setAttendant(null);
  };

  return (
    <View>
      <Group>
        <ChipGroup
          testID="hk-admin-rooms-status"
          accessibilityLabel="Status"
          options={STATUS_FILTERS.map(({ value, label, icon }) => ({ value, label, icon, count: counts[value] }))}
          value={status}
          onChange={(value) => setStatus(value as StatusFilter)}
        />
        {attendantOptions(board.rooms, board.allocation).length > 0 ? (
          <>
            <View style={{ height: space.md }} />
            <View ref={attendantRef}>
              <Card>
                <Row
                  testID="hk-admin-rooms-attendant"
                  icon="people"
                  title="Attendant"
                  value={attendant ?? EVERYONE.name}
                  onPress={() => setPicker(true)}
                  accessibilityLabel={`Attendant, ${attendant ?? EVERYONE.name}. Change.`}
                />
              </Card>
            </View>
          </>
        ) : null}
      </Group>

      {board.allocation_error ? (
        <Group>
          <Banner
            testID="hk-admin-allocation-error"
            tone="warn"
            icon="alert"
            title="Room allocations could not be loaded"
            message="The room status, the guests and who is allocated are not available right now. Attendant progress and comments remain."
          />
        </Group>
      ) : null}

      <Group>
        <Section title="Rooms" aside={`${shown.length} of ${board.rooms.length}`}>
          {board.rooms.length === 0 ? (
            <EmptyState testID="hk-admin-rooms-none" icon="bed" tone="fill" title="No rooms on the board yet" message="Rooms appear here as soon as the TV board lists them." />
          ) : shown.length === 0 ? (
            <EmptyState testID="hk-admin-rooms-empty" icon="search" tone="fill" title="No rooms match" message="No room has this status for this attendant." action={{ label: 'Clear filters', onPress: clear }} />
          ) : (
            <View testID="hk-admin-rooms-list" style={{ gap: space.md }}>
              {shown.map((room) => (
                <BoardRoomCard
                  key={room.room_no}
                  room={room}
                  open={openRoom === room.room_no}
                  onToggle={() => setOpenRoom(openRoom === room.room_no ? null : room.room_no)}
                  onOpenVisit={(id) => open(visitRoute(id))}
                />
              ))}
            </View>
          )}
        </Section>
      </Group>

      <StaffPicker
        visible={picker}
        onClose={() => setPicker(false)}
        mode="single"
        title="Attendant"
        subtitle="Rooms this person is allocated, or logged either service of."
        search={search}
        onPick={(person) => (person.name === EVERYONE.name ? clearAttendant() : setAttendant(person.name))}
        opener={attendantRef}
        testID="hk-admin-rooms-attendant-picker"
      />
    </View>
  );
}

/**
 * `/m/hk/admin/rooms` (HK-14): "Rooms and daily progress" of the service day. Every room of the TV board, with its status, the guests,
 * the status of both services, the Minibar and the notes; a filter by status (All, To do, In progress, Done, Not serviced) and by
 * attendant. The board is read again once a minute while it is open (its notes are also written on the TV board, which cannot send a
 * notice), on a visit notice and when the screen comes back into focus.
 *
 * States: a skeleton with the footprint of the cards; an empty board; a filter that matches nothing (with "Clear filters"); the error
 * with "Try again"; offline (the board stays); and forbidden without `hk.admin` or on a 403.
 */
export function RoomsScreen({ status }: RoomsScreenProps = {}) {
  const { space } = useTheme();
  const allowed = useAdminAllowed();
  const query = useRoomsBoard(allowed);
  const initial = statusFilterOf(Array.isArray(status) ? status[0] : status);
  const navBar = <NavBar testID="hk-admin-rooms-nav" title="Rooms" largeTitle leading={BACK} />;

  return (
    <AdminBoard
      testID="hk-admin-rooms"
      navBar={navBar}
      allowed={allowed}
      query={query}
      errorTitle="Couldn't load the rooms board"
      skeleton={
        <>
          <SkeletonRow count={1} lines={1} card accessibilityLabel="Loading the filters" />
          <View style={{ height: space.xxl }} />
          <SkeletonRow count={4} card lines={2} accessibilityLabel="Loading the rooms" />
        </>
      }
    >
      {(board) => <RoomsContent board={board} initialStatus={initial} />}
    </AdminBoard>
  );
}
