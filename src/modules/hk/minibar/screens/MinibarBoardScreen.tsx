/**
 * /m/hk/minibar: the Minibar board of the service day (wave C plan section 4, parity rows HK-07 to HK-11, HK-19 and HK-20).
 *
 * A list of the cards, grouped by room (a room with two Minibars shows both under its heading), each with the last action (what, by
 * whom and when) and a state pill: Open, Refilled, Items already there, Do not disturb, Double lock, Refused, or Second refill open.
 * A card opens its sheet (`MinibarCardSheet`): the outcome chips, one stepper per item, the note, Save; the second refill; and for a
 * housekeeping admin, Reopen card and Open second refill.
 *
 * Every state is covered: loading (a skeleton with the footprint of the cards), no cards, an error with "Try again", offline (what is
 * cached stays, with the banner counting the changes waiting on the phone) and forbidden (the portal's 403, for a person without
 * the Minibar right).
 *
 * The board is read when the screen opens, when it comes back into focus and on a change notice of `hk`/`minibar`. A save that the
 * portal refused is said here in the portal's own words, with the card as the portal holds it. What was typed with no signal (a note,
 * quantities) is sent when the phone is back online, whether or not the card's sheet is open.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';

import { isApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  SearchField,
  Section,
  SkeletonRow,
  Text,
  useScreenScroll,
  useTheme,
} from '@/ui';

import { KIND_MINIBAR_SAVE, KIND_MINIBAR_SECOND } from '../../api';
import { dismissRejection, useRejections } from '../../rejections';
import { goBack } from '../../rooms/MyRoomsScreen';
import { cardTitle, cardView, groupRooms, villaType, type RoomGroup } from '../board';
import { MinibarCardRow } from '../components/MinibarCardRow';
import { MinibarCardSheet } from '../components/MinibarCardSheet';
import { useAdoptDrafts, useCardEvents, useFlushWaitingDrafts, useMinibarBoard, usePendingSaves, type PendingSave } from '../hooks';
import { draftBook, sheetOfProgress } from '../progress';
import type { MinibarBoard, MinibarCard } from '../schemas';

/** The two writes of the Minibar whose refusals the board shows. */
const REFUSAL_KINDS: readonly string[] = [KIND_MINIBAR_SAVE, KIND_MINIBAR_SECOND];

/** FlashList wrapped for Reanimated, so the NavBar can follow its scroll (`<Screen scroll="list">`). */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

/** Whether a card's room number, heading, area or kind of villa holds the search. */
export function matchesSearch(card: MinibarCard, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (needle === '') return true;
  return [card.room_no, card.label, card.area_label, villaType(card.room_no)].some((part) => part !== null && part.toLowerCase().includes(needle));
}

/** "130 cards", or "7 of 130 cards shown". */
export function countLine(shown: number, total: number): string {
  const noun = `${total} ${total === 1 ? 'card' : 'cards'}`;
  return shown === total ? noun : `${shown} of ${noun} shown`;
}

interface RoomGroupItemProps {
  board: MinibarBoard;
  group: RoomGroup;
  pendingSaves: ReadonlyMap<string, PendingSave>;
  online: boolean;
  onOpen: (card: MinibarCard, opener: React.RefObject<View | null>) => void;
}

/** One room: its card on its own, or its two cards under the room's heading. */
function RoomGroupItem({ board, group, pendingSaves, online, onOpen }: RoomGroupItemProps) {
  const two = group.cards.length > 1;
  return (
    <Group testID={`hk-minibar-group-${group.roomNo}`}>
      {two ? <Section title={`Room ${group.roomNo}`} aside={`${group.cards.length} Minibars`} /> : null}
      <Card>
        {group.cards.map(({ card }) => (
          <MinibarCardRow
            key={card.id}
            board={board}
            card={card}
            pending={pendingSaves.get(card.id) ?? null}
            online={online}
            namesArea={two}
            onPress={(opener) => onOpen(card, opener)}
          />
        ))}
      </Card>
    </Group>
  );
}

export function MinibarBoardScreen() {
  const { space } = useTheme();
  const canAdmin = useCan('hk.admin');
  // The board is always asked, even when the rights of the phone are not known yet (a start offline): the portal's 403 is the
  // forbidden state. Gating the read on `hk.minibar` would tell a Minibar attendant without a connection "You don't have access".
  const query = useMinibarBoard();
  const board = query.data?.data ?? null;
  useAdoptDrafts(board);
  const online = useIsOnline();
  // What is still waiting on the cards (typed with no signal) goes out now that the phone is back, or was back when this opened.
  useFlushWaitingDrafts(board, online);
  // The banner counts everything this person's phone is holding back, from every app, like the shell's own banner.
  const { pending: queued } = useOutbox();
  const pendingSaves = usePendingSaves();
  const refused = useRejections({ kinds: REFUSAL_KINDS });
  const log = useCardEvents(board?.date ?? '');
  const [openId, setOpenId] = useState<string | null>(null);
  // The card the sheet draws: the open one, or the one that was open while the sheet goes down.
  const [shown, setShown] = useState<MinibarCard | null>(null);
  // The row that opened it, so screen reader focus goes back to it when the sheet closes.
  const [opener, setOpener] = useState<React.RefObject<View | null> | null>(null);
  const [opening, setOpening] = useState(0);
  const [search, setSearch] = useState('');

  const open = useCallback(
    (card: MinibarCard, row: React.RefObject<View | null>) => {
      if (!board) return;
      // The draft is there before the sheet draws, so the card opens on what was typed, with no empty first frame.
      draftBook.open(card.id, board.date, sheetOfProgress(board.progress[card.id], board.items.map((item) => item.key)));
      setShown(card);
      setOpener(row);
      setOpenId(card.id);
      setOpening((count) => count + 1);
      log(card.id, { action: 'toggle', quantity: 1 });
    },
    [board, log],
  );

  const close = useCallback(() => {
    if (openId !== null) log(openId, { action: 'toggle', quantity: 0 });
    setOpenId(null);
  }, [log, openId]);

  const views = useMemo(() => (board ? board.cards.map((card) => cardView(board, card)) : []), [board]);
  const groups = useMemo(() => groupRooms(views.filter((view) => matchesSearch(view.card, search))), [views, search]);
  const openCard = openId !== null && board ? (board.cards.find((card) => card.id === openId) ?? shown) : shown;

  const navBar = (
    <NavBar
      testID="hk-minibar-nav"
      title="Minibar"
      largeTitle
      subtitle={board?.date ? formatDate(board.date, { weekday: true, year: 'never' }) : undefined}
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );

  const banner = !online ? (
    <OfflineBanner testID="hk-minibar-offline" status="offline" pendingCount={queued} />
  ) : queued > 0 ? (
    <OfflineBanner testID="hk-minibar-syncing" status="syncing" pendingCount={queued} />
  ) : null;

  const refusals = refused.map((item) => (
    <Banner
      key={item.id}
      testID={`hk-minibar-refused-${item.id}`}
      tone="danger"
      title={item.card ? `${cardTitle(item.card)} was not saved` : 'A Minibar card was not saved'}
      message={item.message}
      action={{ label: 'Dismiss', onPress: () => dismissRejection(item.id) }}
    />
  ));

  // A 403 is final whatever is cached: the Minibar right was taken away, so the cached board (from the disk, or read before) and its
  // card sheet are not shown any more. A save would only be refused.
  const error = query.error;
  if (isApiError(error) && error.status === 403) {
    return (
      <Screen testID="hk-minibar-screen" navBar={navBar}>
        <View style={{ gap: space.md }}>
          <ForbiddenState testID="hk-minibar-forbidden" action={{ label: 'Go back', onPress: goBack }} />
        </View>
      </Screen>
    );
  }

  if (!board) {
    return (
      <Screen testID="hk-minibar-screen" navBar={navBar} onRefresh={() => query.refetch()}>
        <View style={{ gap: space.md }}>
          {banner}
          {query.isError ? (
            <ErrorState
              testID="hk-minibar-error"
              title="Couldn't load the Minibar"
              error={error}
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          ) : query.fetchStatus === 'paused' ? (
            <EmptyState
              testID="hk-minibar-offline-empty"
              icon="cloud-off"
              title="You're offline"
              message="The Minibar board loads as soon as the phone is back online. What you opened once stays on the phone."
            />
          ) : (
            <View testID="hk-minibar-loading">
              <SkeletonRow count={5} card lines={2} accessibilityLabel="Loading the Minibar board" />
            </View>
          )}
        </View>
      </Screen>
    );
  }

  return (
    <>
      <Screen testID="hk-minibar-screen" navBar={navBar} scroll="list">
        <BoardList
          groups={groups}
          refetching={query.isRefetching}
          onRefresh={() => void query.refetch()}
          header={
            <View style={{ gap: space.md, paddingHorizontal: space.gutter, paddingBottom: space.xs }}>
              {banner}
              {refusals}
              <SearchField testID="hk-minibar-search" value={search} onChange={setSearch} placeholder="Find room or area" />
              <Text testID="hk-minibar-count" role="caption" tone="muted">
                {countLine(groups.reduce((sum, group) => sum + group.cards.length, 0), board.cards.length)}
              </Text>
            </View>
          }
          empty={
            board.cards.length === 0 ? (
              <EmptyState
                testID="hk-minibar-empty"
                icon="bottle"
                title="No Minibar cards"
                message="When a room gets a Minibar, its card shows here."
              />
            ) : (
              <EmptyState testID="hk-minibar-no-match" icon="search" title="No card matches" message="Try a room number, an area or a kind of villa." />
            )
          }
          renderGroup={(group) => (
            <RoomGroupItem board={board} group={group} pendingSaves={pendingSaves} online={online} onOpen={open} />
          )}
          extra={{ online, pendingSaves }}
        />
      </Screen>
      <MinibarCardSheet
        visible={openId !== null}
        board={board}
        card={openCard}
        opening={opening}
        pending={openId !== null ? (pendingSaves.get(openId) ?? null) : null}
        online={online}
        canAdmin={canAdmin}
        onClose={close}
        opener={opener ?? undefined}
      />
    </>
  );
}

interface BoardListProps {
  groups: RoomGroup[];
  refetching: boolean;
  onRefresh: () => void;
  header: React.ReactElement;
  empty: React.ReactElement;
  renderGroup: (group: RoomGroup) => React.ReactElement;
  /** Changes whenever something the rows show changed (the connection, a save that waits), so they are drawn again. */
  extra: unknown;
}

/** The board as a list that scrolls by itself under the large title, with pull to refresh. */
function BoardList({ groups, refetching, onRefresh, header, empty, renderGroup, extra }: BoardListProps) {
  const { color, space } = useTheme();
  const screen = useScreenScroll();
  const inset = screen?.contentInset;
  return (
    <AnimatedFlashList
      testID="hk-minibar-list"
      data={groups}
      extraData={extra}
      keyExtractor={(group) => group.roomNo}
      renderItem={({ item }) => renderGroup(item)}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      onScroll={screen?.scrollHandler as never}
      scrollEventThrottle={screen ? 16 : undefined}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: (inset?.bottom ?? 0) + space.xl }}
      refreshControl={
        <RefreshControl refreshing={refetching} onRefresh={onRefresh} tintColor={color.muted} colors={[color.skyInk]} progressViewOffset={screen?.navHeight} />
      }
    />
  );
}
