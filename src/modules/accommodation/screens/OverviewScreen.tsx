import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import { ExportButton, StaffPicker, StatGrid, type Person } from '@/features/opskit';
import { isApiError } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  ActionSheet,
  Banner,
  ChipGroup,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Group,
  NavBar,
  Screen,
  SearchField,
  Segmented,
  Skeleton,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { EXPORT_MIME, EXPORT_PATH, fetchAssignableUsers } from '../api';
import { FlagSheet } from '../components/FlagSheet';
import { GuestSheet } from '../components/GuestSheet';
import { RoomCard } from '../components/RoomCard';
import { RoomFormSheet } from '../components/RoomFormSheet';
import { RoomSheet, type ControlRef, type RoomSheetActions } from '../components/RoomSheet';
import { assignQuestion, blockSegmentLabel, cutListSentence, filterRooms, matchesByBlock, roomName, statsOf, toCandidate } from '../format';
import { BUSY_SENTENCE, cachedOverview, useOverview, usePhotoUploads, useWrites } from '../hooks';
import { leave, newRoomRoute } from '../navigation';
import type { Candidate, Occupant, Overview, Room } from '../schemas';

/** What is drawn over the room sheet while it waits: the sheet host shows one sheet at a time, so the room sheet steps aside. */
type Overlay = 'picker' | 'guest' | 'flag' | 'edit';

export interface OverviewScreenProps {
  /** The block the screen opens on (the route's `block` parameter). Default: the first block the server lists. */
  initialBlock?: string;
}

function isCandidate(person: Person): person is Person & Candidate {
  return 'current_room_id' in person;
}

/** "Block A" for a segment. */
const blockLabel = (block: string) => `Block ${block}`;

/** Two cards to a row; an odd last card keeps its half of the row. */
function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

/**
 * Accommodation (ACC-01 to ACC-13): the staff housing manager. A switch for the blocks the server lists with the numbers of the
 * block (rooms, beds, occupied), a search over room numbers and occupant names, and the rooms as a grid of cards. A room opens as
 * a sheet where the manager changes who lives in it, its captain, flag, notes and photos.
 *
 * Every change needs a connection and is sent as it is pressed: the server answers with the room as it is now and the card
 * changes from that answer. "Rotate captains now" is in the "•••" menu behind a question, "New room" is the "+" button, and
 * Export gives the Excel file. Only people with `accommodation.access` see more than the "no access" card.
 */
export function OverviewScreen({ initialBlock }: OverviewScreenProps) {
  const access = useCan('accommodation.access');
  const online = useIsOnline();
  const client = useQueryClient();
  const { space } = useTheme();
  const query = useOverview(access);
  // The server's sentence after a write is shown once no sheet is waiting for the answer: opening a sheet takes a toast away.
  const pendingSentence = useRef<string | null>(null);
  const [announced, setAnnounced] = useState(0);
  const writes = useWrites({
    announce: (message) => {
      pendingSentence.current = message;
      setAnnounced((count) => count + 1);
    },
  });
  const uploads = usePhotoUploads(writes);

  const [block, setBlock] = useState<string | undefined>(initialBlock);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [overlay, setOverlayState] = useState<Overlay | null>(null);
  const overlayRef = useRef<Overlay | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const moreRef = useRef<View>(null);
  const [cardOpener, setCardOpener] = useState<React.RefObject<View | null> | null>(null);
  /** The "Add occupant" button the picker was opened from: the question about the chosen person brings screen reader focus back to it. */
  const addStaffOpener = useRef<ControlRef | null>(null);
  /** False once the screen has gone away: a question that was about to open is not opened over another screen. */
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  /** The picker's line for a search whose list the server cut. Null while a search runs, or when everyone who matched is listed. */
  const [cut, setCut] = useState<string | null>(null);

  const overview: Overview | undefined = query.data;
  const room = overview && openId !== null ? (overview.rooms.find((item) => item.id === openId) ?? null) : null;

  const showOverlay = useCallback((next: Overlay | null) => {
    overlayRef.current = next;
    setOverlayState(next);
  }, []);

  const busy = writes.busy !== null;
  const rotating = writes.busy === 'rotate';

  useEffect(() => {
    if (pendingSentence.current !== null && overlay === null) {
      toast({ message: pendingSentence.current, tone: 'success' });
      pendingSentence.current = null;
    }
  }, [announced, overlay]);

  // --- asking before a change that tells somebody -----------------------------------------------------------------------
  // Each question is handed the button that started it, so that screen reader focus goes back to that button when the question
  // has closed. The buttons of the room sheet stay on screen under their question. The picker has already closed when its question
  // opens and the room sheet is back under it, so that question goes back to the "Add occupant" button the picker was opened from.

  /** Lets React finish what a press started (the room sheet is presented again, and the sheet host moves focus into it). */
  const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  const addStaff = async (target: Room, person: Candidate) => {
    // Picking a person closes the picker, which brings the room sheet back under the question. The sheet host moves focus into
    // a sheet once it has risen (320 ms after it is presented), so a question opened at once would take focus first and lose it
    // to the room sheet's title a moment later. Opened one tick later, its move is the last one, and focus stays in the question.
    await nextTick();
    if (!onScreen.current) return;
    const rooms = cachedOverview(client)?.rooms ?? [];
    const yes = await confirm({ ...assignQuestion(person, target, rooms), opener: addStaffOpener.current ?? undefined });
    if (yes) await writes.addStaff(target, person);
  };

  const askRemove = async (target: Room, occupant: Occupant, opener: ControlRef) => {
    const staff = !occupant.is_guest;
    const handover = occupant.is_captain && target.captain_enabled ? ' The captain role passes to whoever has lived here longest.' : '';
    const yes = await confirm({
      title: `Remove ${occupant.name} from ${target.room_number}?`,
      message: staff ? `They will be told.${handover}` : `External guests are not told.${handover}`,
      confirmLabel: 'Remove',
      destructive: true,
      opener,
    });
    if (yes) await writes.remove(target, occupant);
  };

  const askMakeCaptain = async (target: Room, occupant: Occupant, opener: ControlRef) => {
    const yes = await confirm({
      title: `Make ${occupant.name} captain of ${target.room_number}?`,
      message: 'They will be told, and so will their roommates.',
      confirmLabel: 'Make captain',
      opener,
    });
    if (yes) await writes.makeCaptain(target, occupant);
  };

  const askRemoveCaptain = async (target: Room, occupant: Occupant, opener: ControlRef) => {
    const yes = await confirm({
      title: `Remove ${occupant.name} as captain?`,
      message: 'The room will have no captain until you choose someone, or the weekly rotation does.',
      confirmLabel: 'Remove captain',
      destructive: true,
      opener,
    });
    if (yes) await writes.clearCaptain(target);
  };

  const askDelete = async (target: Room, opener: ControlRef) => {
    const yes = await confirm({
      title: `Delete ${target.room_number}?`,
      message: `${roomName(target)} is removed from Block ${target.block}. This can't be undone.`,
      confirmLabel: 'Delete room',
      destructive: true,
      opener,
    });
    if (yes && (await writes.removeRoom(target))) setOpenId(null);
  };

  const askRotate = async () => {
    // A change is being sent: the question is not asked, because its answer could not be sent now.
    if (busy) {
      toast({ message: BUSY_SENTENCE, tone: 'info' });
      return;
    }
    const yes = await confirm({
      title: 'Rotate captains now?',
      message: 'Every room that has not been rotated this week gets a new captain. The new captains and their roommates will be told.',
      confirmLabel: 'Rotate captains',
      opener: moreRef,
    });
    if (yes) await writes.rotate();
  };

  const actions: RoomSheetActions = {
    onAddStaff: (_target, opener) => {
      addStaffOpener.current = opener;
      setCut(null);
      showOverlay('picker');
    },
    onAddGuest: () => showOverlay('guest'),
    onRemove: (target, occupant, opener) => void askRemove(target, occupant, opener),
    onMakeCaptain: (target, occupant, opener) => void askMakeCaptain(target, occupant, opener),
    onRemoveCaptain: (target, occupant, opener) => void askRemoveCaptain(target, occupant, opener),
    onFlag: () => showOverlay('flag'),
    onEdit: () => showOverlay('edit'),
    onDelete: (target, opener) => void askDelete(target, opener),
    onPhotoAdd: (target, image) => uploads.add(target, image),
    onPhotoRemove: (target, photo) => void writes.removePhoto(target, photo),
    onPhotoRetry: (target, id) => uploads.retry(target, id),
    onPhotoDrop: (id) => uploads.drop(id),
  };

  const searchPeople = useCallback(
    async (text: string, signal: AbortSignal) => {
      // A search has started: what the last one said about a cut list is true for its own list only.
      setCut(null);
      const found = await fetchAssignableUsers(text, signal);
      const rooms = cachedOverview(client)?.rooms ?? [];
      // A search that was replaced while it was out does not speak for the list that is on screen.
      if (!signal.aborted) setCut(cutListSentence(found.users, found.total));
      return found.users.map((user) => toCandidate(user, rooms));
    },
    [client],
  );

  // --- what to show -----------------------------------------------------------------------------------------------------

  const forbidden = !access || (isApiError(query.error) && query.error.isForbidden());
  const blocks = overview?.blocks ?? [];
  const active = block !== undefined && blocks.includes(block) ? block : (blocks[0] ?? '');
  const shown = overview ? filterRooms(overview.rooms, active, search) : [];
  const searching = search.trim() !== '';

  const openNewRoom = () => requireOnline(() => router.push(newRoomRoute(active) as never), { toast });

  const navBar = (
    <NavBar
      testID="accommodation-nav"
      title="Accommodation"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
      trailing={
        forbidden || !overview ? undefined : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <GlassButton testID="accommodation-new" icon="plus" accessibilityLabel="New room" disabled={!online} onPress={openNewRoom} />
            <GlassButton
              ref={moreRef}
              testID="accommodation-more"
              label="•••"
              accessibilityLabel="More actions"
              onPress={() => setMenuOpen(true)}
            />
          </View>
        )
      }
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState testID="accommodation-forbidden" action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (!overview && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="accommodation-error"
          title="Couldn't load the rooms"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (!overview && query.fetchStatus === 'paused') {
    body = (
      <Group>
        <ErrorState
          testID="accommodation-offline-empty"
          title="Couldn't load the rooms"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (!overview) {
    body = <LoadingBody />;
  } else {
    const stats = statsOf(overview, active);
    const elsewhere = searching
      ? Object.entries(matchesByBlock(overview.rooms, blocks, search)).find(([name, count]) => name !== active && count > 0)
      : undefined;
    body = (
      <>
        {rotating ? (
          <Group>
            <Banner
              testID="accommodation-rotating"
              tone="ok"
              icon="refresh"
              busy
              title="Rotating captains..."
              message="Every room is checked and the new captains are told. This can take a few seconds."
            />
          </Group>
        ) : null}

        {!online ? (
          <Group>
            <Banner
              testID="accommodation-offline"
              tone="warn"
              icon="cloud-off"
              title="Offline · rooms can't be changed"
              message="You can still read the rooms you have loaded."
            />
          </Group>
        ) : null}

        <Group style={{ marginBottom: space.lg }}>
          <BlockSwitch blocks={blocks} active={active} overview={overview} onChange={setBlock} />
        </Group>

        <Group style={{ marginBottom: space.lg }}>
          <StatGrid
            testID="accommodation-stats"
            items={[
              { label: 'Rooms', value: stats.rooms },
              { label: 'Beds', value: stats.beds },
              { label: 'Occupied', value: stats.occupied, caption: `of ${stats.beds} beds` },
            ]}
          />
        </Group>

        <Group style={{ marginBottom: space.lg }}>
          <SearchField testID="accommodation-search" value={search} onChange={setSearch} placeholder="Search room or name" accessibilityLabel="Search rooms and people" />
        </Group>

        <Group>
          {shown.length === 0 ? (
            searching ? (
              <EmptyState
                testID="accommodation-no-match"
                icon="search"
                tone="fill"
                title={`No match in ${blockLabel(active)}`}
                message={elsewhere ? `${elsewhere[1]} ${elsewhere[1] === 1 ? 'room matches' : 'rooms match'} in ${blockLabel(elsewhere[0])}.` : 'Try a different room number or name.'}
                action={elsewhere ? { label: `Show ${blockLabel(elsewhere[0])}`, onPress: () => setBlock(elsewhere[0]) } : undefined}
              />
            ) : (
              <EmptyState
                testID="accommodation-empty"
                icon="building"
                tone="fill"
                title={`No rooms in ${blockLabel(active)} yet`}
                message="Add one room, or a whole range at once."
                action={online ? { label: 'Add rooms to this block', onPress: openNewRoom } : undefined}
              />
            )
          ) : (
            <View testID="accommodation-grid" style={{ gap: space.md }}>
              {chunk(shown, 2).map((row) => (
                <View key={row[0].id} style={{ flexDirection: 'row', gap: space.md }}>
                  {row.map((item) => (
                    <RoomCard
                      key={item.id}
                      room={item}
                      onPress={(picked, opener) => {
                        setCardOpener(opener as React.RefObject<View | null>);
                        // A room that was open when it was deleted (here or on another phone) may have left an overlay behind.
                        showOverlay(null);
                        setOpenId(picked.id);
                      }}
                    />
                  ))}
                  {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
                </View>
              ))}
            </View>
          )}
        </Group>

        <Group>
          <ExportButton
            testID="accommodation-export"
            label="Export to Excel"
            path={EXPORT_PATH}
            fileName="Accommodation.xlsx"
            mime={EXPORT_MIME}
            tone="secondary"
            block
          />
        </Group>
      </>
    );
  }

  const open = overview !== undefined && !forbidden;

  return (
    <>
      <Screen testID="accommodation-screen" navBar={navBar} onRefresh={forbidden ? undefined : () => query.refetch()}>
        {body}
      </Screen>

      {open ? (
        <>
          <RoomSheet
            visible={openId !== null && overlay === null}
            room={room}
            localPhotos={uploads.photos}
            busy={busy}
            opener={cardOpener ?? undefined}
            // The sheet steps aside for the picker and the forms: that is not the person closing it.
            onClose={() => {
              if (overlayRef.current === null) setOpenId(null);
            }}
            actions={actions}
          />
          <StaffPicker
            testID="accommodation-picker"
            visible={overlay === 'picker' && room !== null}
            onClose={() => {
              setCut(null);
              showOverlay(null);
            }}
            title="Add occupant"
            subtitle={[room ? `To ${roomName(room)}, Block ${room.block}` : null, cut].filter((line): line is string => line !== null).join(' · ') || undefined}
            placeholder="Search by name, staff ID or department"
            search={searchPeople}
            excludeStaffIds={room ? room.occupants.map((occupant) => occupant.staff_id).filter((id) => id !== '') : []}
            onPick={(person) => {
              if (room && isCandidate(person)) void addStaff(room, person);
            }}
          />
          <GuestSheet visible={overlay === 'guest' && room !== null} room={room} busy={busy} onClose={() => showOverlay(null)} onAdd={writes.addGuest} />
          <FlagSheet visible={overlay === 'flag' && room !== null} room={room} busy={busy} onClose={() => showOverlay(null)} onSave={writes.saveFlag} />
          <RoomFormSheet visible={overlay === 'edit' && room !== null} room={room} busy={busy} onClose={() => showOverlay(null)} onSave={writes.saveRoom} />
          <ActionSheet
            visible={menuOpen}
            onClose={() => setMenuOpen(false)}
            title="Accommodation"
            opener={moreRef}
            message={rotating ? 'Captains are being rotated now.' : busy ? 'A change is being sent. Wait until it has finished.' : undefined}
            actions={[
              {
                label: rotating ? 'Rotating captains...' : 'Rotate captains now',
                disabled: !online || busy,
                onPress: () => requireOnline(() => void askRotate(), { toast }),
              },
            ]}
          />
        </>
      ) : null}
    </>
  );
}

interface BlockSwitchProps {
  blocks: readonly string[];
  active: string;
  overview: Overview;
  onChange: (block: string) => void;
}

/** The blocks the server lists. Two to five fit a segmented control; more become chips; a single block needs no switch. */
function BlockSwitch({ blocks, active, overview, onChange }: BlockSwitchProps) {
  if (blocks.length < 2) return null;
  const options = blocks.map((name) => ({ value: name, label: blockLabel(name), count: statsOf(overview, name).rooms }));
  if (blocks.length > 5) {
    return <ChipGroup testID="accommodation-blocks" accessibilityLabel="Block" options={options} value={active} onChange={onChange} />;
  }
  return (
    <Segmented
      testID="accommodation-blocks"
      accessibilityLabel="Block"
      options={options.map((option) => ({ ...option, accessibilityLabel: blockSegmentLabel(option.value, option.count) }))}
      value={active}
      onChange={onChange}
    />
  );
}

/** The footprint of the loaded screen: the switch, three numbers, the search and four cards. */
function LoadingBody() {
  const { space, radius } = useTheme();
  const pair = (height: number) => (
    <View style={{ flexDirection: 'row', gap: space.md }}>
      <View style={{ flex: 1 }}>
        <Skeleton height={height} radius={radius.card} />
      </View>
      <View style={{ flex: 1 }}>
        <Skeleton height={height} radius={radius.card} />
      </View>
    </View>
  );
  return (
    <Group testID="accommodation-loading" accessible accessibilityLabel="Loading" accessibilityRole="progressbar" style={{ gap: space.md }}>
      <Skeleton height={44} radius={radius.seg} />
      {pair(88)}
      <Skeleton height={44} radius={radius.field} />
      {pair(140)}
      {pair(140)}
    </Group>
  );
}
