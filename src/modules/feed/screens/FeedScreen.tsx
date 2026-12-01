import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { FlashList, type FlashListRef, type ListRenderItemInfo } from '@shopify/flash-list';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useQueryClient } from '@tanstack/react-query';

import { requireOnline, useIsOnline } from '@/lib/net';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LinkButton,
  NavBar,
  PressableScale,
  Screen,
  Spinner,
  TAB_BAR_CLEARANCE,
  Text,
  toast,
  useScreenScroll,
  useScrollToTopOnTabPress,
  useTheme,
  type ErrorLike,
} from '@/ui';
import { duration, easing } from '@/ui/theme';

import { FeedCard } from '../components/FeedCard';
import { FeedSkeleton } from '../components/FeedSkeleton';
import { InstagramStrip } from '../components/InstagramStrip';
import { openExternal } from '../components/MediaPager';
import type { CardExtras } from '../components/types';
import { useFeedActions } from '../compose/useFeedActions';
import { useFeed, useInstagram } from '../hooks/useFeed';
import { useReactionSync } from '../hooks/useReactionSync';
import { DEFAULT_FEED_TAB, FEED_TABS, cardKindOf, feedTabOf, feedTabSpokenLabel, type FeedTab } from '../items';
import { toggleReaction } from '../reactions';
import type { FeedItem, InstagramTile } from '../types';

/** FlashList wrapped for Reanimated, so the NavBar can follow its scroll (`<Screen scroll="list">`). */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

/** How near the end of the list (as a share of its height) the next page is asked for. */
const END_REACHED_THRESHOLD = 0.5;

/**
 * How many pages in a row the screen reads by itself for a tab that has nothing on the pages loaded. The server builds the whole
 * feed for every page, so a tab with no entry at all (or only old ones) must not read the feed to its end behind a skeleton: after
 * this many the tab says so and offers "Look further back", which reads the next batch.
 */
export const FEED_SEARCH_PAGES = 5;

/**
 * What an empty tab says, and what the tab says when it stopped looking or cannot look further. The test ids are `feed-empty-<tab>`,
 * `feed-<tab>-searched` (with the "Look further back" button), `feed-<tab>-offline` and `feed-<tab>-error`.
 */
const TAB_COPY: Record<FeedTab, { empty: string; emptyMessage: string; searchedMessage: string; offlineMessage: string; moreError: string }> = {
  staff: {
    empty: 'No staff posts yet',
    emptyMessage: 'Posts from your colleagues will appear here.',
    searchedMessage: 'None in the latest part of the feed. Older posts may be further back.',
    offlineMessage: "None in the posts saved on this phone. More will load when you're connected.",
    moreError: "Couldn't load more posts",
  },
  reviews: {
    empty: 'No reviews yet',
    emptyMessage: 'Guest reviews and the resort’s Instagram posts will appear here.',
    searchedMessage: 'None in the latest part of the feed. Older reviews may be further back.',
    offlineMessage: "None in the reviews saved on this phone. More will load when you're connected.",
    moreError: "Couldn't load more reviews",
  },
};

/** What the error card is told when the phone is offline and nothing is cached: it says "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

function isForbidden(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 403 || code === 'forbidden';
}

export interface FeedScreenProps {
  /** Shown at the end of the navigation bar on both tabs. Without it the screen shows the "New post" button on the Staff tab, for a person who may post. */
  headerRight?: React.ReactNode;
}

/**
 * The Feed tab (FEED-01, FEED-02, FEED-06, FEED-09, Y-APP-03): the same unified feed as the website, newest first with pinned
 * posts on top, in two tabs. **Staff** (the one the app opens on) holds everything colleagues create: posts, announcements, jobs,
 * the TripAdvisor mentions card, and trip, event and activity cards. **Reviews** holds the guest reviews and the resort's Instagram
 * posts, with the Instagram strip. Every entry is on exactly one tab (`feedTabOf`). The split is done on the phone; the loaded pages
 * are kept for offline reading, and the heart counts of the loaded cards are asked again when the tab gains focus and every minute
 * while it is open.
 *
 * The chosen tab lives in this screen's state: it is kept while the app runs (the Feed tab of the app stays mounted) and never
 * written to storage, so every start of the app opens on Staff. The "New post" button is on the Staff tab only.
 *
 * It is a tab, so it has the tab bar and the global offline banner around it, and nothing of its own for those.
 */
export function FeedScreen({ headerRight }: FeedScreenProps = {}) {
  // The card menu, who gave a heart, Translate and the "New post" button (task A-APP-21).
  const actions = useFeedActions({ compose: true });
  const [tab, setTab] = useState<FeedTab>(DEFAULT_FEED_TAB);
  return (
    <Screen
      scroll="list"
      bottomInset={TAB_BAR_CLEARANCE}
      testID="feed-screen"
      navBar={<NavBar title="Feed" largeTitle trailing={headerRight ?? (tab === 'staff' ? actions.headerRight : null)} />}
    >
      <FeedList tab={tab} onTab={setTab} extrasFor={actions.extrasFor} />
      {actions.overlays}
    </Screen>
  );
}

/**
 * Where a tab was left: `null` at the top (the Staff / Reviews control in view), or the card at the top of what the person saw,
 * by key, and how far the list was scrolled past that card's top. A card, not a pixel offset: one list serves both tabs, so the
 * list's heights by index belong to whichever tab it drew last, and new entries can arrive on top while the tab is not showing.
 */
type TabPlace = { key: string; past: number } | null;
type TabPlaces = Record<FeedTab, TabPlace>;
const AT_THE_TOP: TabPlaces = { staff: null, reviews: null };

/**
 * The place of the tab on screen now. `scrolledY` is the Screen's own record of the scroll (written on every scroll event). The
 * list's `getAbsoluteLastScrollOffset()` is not used for it: that adds the header height of this render to a scroll position taken
 * with the header of the last scroll event, which is wrong after a tab switch with no scroll (the Reviews header is taller).
 */
function placeOf(list: FlashListRef<FeedItem> | null, cards: readonly FeedItem[], scrolledY: number, insetTop: number): TabPlace {
  if (list === null || cards.length === 0) return null;
  const y = Math.max(0, scrolledY);
  const firstItemOffset = list.getFirstItemOffset();
  // The point in the cards' own space at the top edge of what the person sees (under the floating bar).
  const seen = y + insetTop - firstItemOffset;
  if (seen <= 0) return null;
  let found: TabPlace = null;
  for (let index = 0; index < cards.length; index += 1) {
    const layout = list.getLayout(index);
    if (layout === undefined) break;
    found = { key: cards[index].key, past: y - (firstItemOffset + layout.y) };
    if (layout.y + layout.height > seen) break;
  }
  return found;
}

interface FeedListProps {
  tab: FeedTab;
  onTab: (next: FeedTab) => void;
  extrasFor: (item: FeedItem) => CardExtras;
}

function FeedList({ tab, onTab, extrasFor }: FeedListProps) {
  const { color, space } = useTheme();
  const client = useQueryClient();
  const screen = useScreenScroll();
  const listRef = useRef<FlashListRef<FeedItem>>(null);
  // One list serves both tabs, so each tab's place is kept here and put back when the person returns to it. `restoreTo` is
  // `undefined` while nothing is to be put back.
  const places = useRef<TabPlaces>({ ...AT_THE_TOP });
  const restoreTo = useRef<TabPlace | undefined>(undefined);
  // A read the list starts by itself (focus, foreground) drops the pages after the first: go back to the top with them.
  const { query, items, refresh } = useFeed({
    onTrimmed: () => {
      places.current = { ...AT_THE_TOP };
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    },
  });
  const instagram = useInstagram();
  const online = useIsOnline();
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useScrollToTopOnTabPress('feed', listRef);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // A 403 is final whatever is cached; any other failed refresh keeps the cards that are already there.
  const forbidden = query.isError && isForbidden(query.error);
  const loaded = forbidden ? undefined : items;
  // Nothing to ask about until a card is on screen (and nothing at all after a 403).
  useReactionSync(loaded !== undefined && loaded.length > 0);
  const shown = useMemo(() => loaded?.filter((item) => feedTabOf(item) === tab), [loaded, tab]);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch, fetchStatus } = query;
  const pageCount = query.data?.pages.length ?? 0;
  const copy = TAB_COPY[tab];

  // The Instagram permalink of an Instagram card: the entry carries none, the strip does (same row, key `instagram_<id>`).
  const tileList = instagram.data;
  const tiles: readonly InstagramTile[] = useMemo(() => tileList ?? [], [tileList]);
  const permalinks = useMemo(() => new Map(tiles.map((tile) => [`instagram_${tile.id}`, tile.permalink])), [tiles]);

  const onToggleHeart = useCallback(
    (item: FeedItem) => {
      void toggleReaction(client, item);
    },
    [client],
  );

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<FeedItem>) => (
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: space.md }}>
        <FeedCard item={item} onToggleHeart={onToggleHeart} instagramUrl={permalinks.get(item.key) ?? null} {...extrasFor(item)} />
      </View>
    ),
    [onToggleHeart, permalinks, extrasFor, space.gutter, space.md],
  );

  const empty = shown !== undefined && shown.length === 0;
  const onEndReached = useCallback(() => {
    // An empty tab is the search's business (below), which stops after a batch of pages; the list's end must not carry it on.
    if (empty) return;
    // `cancelRefetch: false`: a pull to refresh that is on its way is not cancelled by the list thinking its end is near.
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage({ cancelRefetch: false });
  }, [empty, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  // A tab can have nothing on the pages loaded so far while more pages exist (the server's pages mix both tabs): go and look,
  // one page at a time, at most FEED_SEARCH_PAGES pages in a row, then say so and offer "Look further back" for the next batch.
  // It is driven by the query's state, not by a tap: it asks again whenever a read of the list has ended (a refetch that was
  // running when the tab was picked, or one that cancelled the search's own page read) and nothing else is running. It stops on
  // a page read that failed (the screen offers "Try again") and while the read waits for the connection.
  const searching = empty && (hasNextPage || isFetchingNextPage);
  // The page count the current batch of the search started at. It belongs to one tab; a refresh that dropped pages ends it.
  const [searchFrom, setSearchFrom] = useState<{ tab: FeedTab; pages: number } | null>(null);
  const batchFrom = searchFrom !== null && searchFrom.tab === tab && searchFrom.pages <= pageCount ? searchFrom.pages : null;
  // Kept in step during render (React's pattern for state that follows other values), so the read below sees the batch at once.
  if (!searching && searchFrom !== null) setSearchFrom(null);
  else if (searching && batchFrom === null) setSearchFrom({ tab, pages: pageCount });
  const searchedOut = searching && batchFrom !== null && pageCount - batchFrom >= FEED_SEARCH_PAGES;
  useEffect(() => {
    if (searching && !searchedOut && hasNextPage && fetchStatus === 'idle' && !isFetchNextPageError) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [searching, searchedOut, hasNextPage, fetchStatus, isFetchNextPageError, pageCount, fetchNextPage]);
  const lookFurther = useCallback(() => setSearchFrom({ tab, pages: pageCount }), [tab, pageCount]);

  // Leaving a tab: write down the card at the top of the screen. Arriving at the other: its card is found again by key and the
  // list is put there with `scrollToIndex`, which waits for the cards around it to be measured, adds this tab's header height
  // and stops at the end of the list. A card that is gone, or a tab left at the top, goes to the top.
  const scrollY = screen?.scrollY;
  const insetTop = screen?.contentInset.top ?? 0;
  const changeTab = useCallback(
    (next: FeedTab) => {
      if (next === tab) return;
      const list = listRef.current;
      places.current[tab] = placeOf(list, shown ?? [], scrollY?.value ?? list?.getAbsoluteLastScrollOffset() ?? 0, insetTop);
      restoreTo.current = places.current[next];
      onTab(next);
    },
    [tab, onTab, shown, scrollY, insetTop],
  );
  useEffect(() => {
    const place = restoreTo.current;
    if (place === undefined) return;
    restoreTo.current = undefined;
    const list = listRef.current;
    if (list === null) return;
    const index = place === null ? -1 : (shown ?? []).findIndex((item) => item.key === place.key);
    if (place === null || index < 0) {
      list.scrollToOffset({ offset: 0, animated: false });
      return;
    }
    void list.scrollToIndex({ index, viewOffset: place.past, animated: false });
  }, [tab, shown]);

  const onRefresh = useCallback(() => {
    // Offline there is nothing to ask: the toast says so and the spinner never starts (a refetch would wait for the network).
    requireOnline(
      () => {
        // A refresh drops every page after the first, so a place kept for the tab that is not showing may be gone: both tabs
        // start at the top again (the person is at the top of this one when they pull).
        places.current = { ...AT_THE_TOP };
        setRefreshing(true);
        void refresh().finally(() => {
          if (alive.current) setRefreshing(false);
        });
      },
      // The connection the screen already watches: asking the monitor cold would say "online" until NetInfo has answered.
      { toast, isOnline: () => online },
    );
  }, [refresh, online]);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      <View style={{ paddingHorizontal: space.gutter }}>
        <FeedTabs tab={tab} onChange={changeTab} testID="feed-tabs" />
      </View>
      {tab === 'reviews' && !forbidden ? (
        <InstagramStrip
          tiles={tiles}
          loading={instagram.isPending && instagram.fetchStatus === 'fetching'}
          onOpen={(tile) => {
            if (tile.permalink !== null) void openExternal(tile.permalink);
          }}
        />
      ) : null}
    </View>
  );

  // What shows in place of cards. FlashList draws it only while there are none.
  let state: React.ReactElement | null;
  if (forbidden) {
    state = <ForbiddenState testID="feed-forbidden" />;
  } else if (query.data === undefined && query.isError) {
    state = (
      <ErrorState
        testID="feed-error"
        title="Couldn't load the feed"
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing cached: the query waits for the connection, so say so instead of a skeleton that never ends.
    state = <ErrorState testID="feed-offline" title="Couldn't load the feed" error={OFFLINE} onRetry={() => void refetch()} />;
  } else if (searching && isFetchNextPageError) {
    // The search could not read the next page: say so and offer another try, never a skeleton that does not end.
    state = (
      <ErrorState
        testID={`feed-${tab}-error`}
        title={copy.moreError}
        error={query.error as ErrorLike}
        onRetry={() => void fetchNextPage()}
        retrying={isFetchingNextPage}
      />
    );
  } else if (searching && (fetchStatus === 'paused' || !online)) {
    // Offline: the pages saved on the phone hold nothing for this tab, and the next one waits for the connection.
    state = <EmptyState testID={`feed-${tab}-offline`} icon="feed" tone="fill" title={copy.empty} message={copy.offlineMessage} />;
  } else if (searchedOut) {
    // The search read its batch of pages and found nothing for this tab: say so, and let the person ask for more.
    state = (
      <EmptyState
        testID={`feed-${tab}-searched`}
        icon="feed"
        tone="fill"
        title={copy.empty}
        message={copy.searchedMessage}
        action={{ label: 'Look further back', onPress: lookFurther }}
      />
    );
  } else if (query.data === undefined || searching) {
    state = <FeedSkeleton count={searching ? 2 : 3} />;
  } else {
    state = <EmptyState testID={`feed-empty-${tab}`} icon="feed" tone="fill" title={copy.empty} message={copy.emptyMessage} />;
  }

  const footer =
    forbidden || shown === undefined || shown.length === 0 ? null : isFetchingNextPage ? (
      <View
        testID="feed-more"
        accessible
        accessibilityLabel="Loading more"
        accessibilityState={{ busy: true }}
        style={{ alignItems: 'center', paddingVertical: space.lg }}
      >
        <Spinner size={20} color={color.muted} />
      </View>
    ) : isFetchNextPageError ? (
      <View testID="feed-more-error" style={{ alignItems: 'center', paddingVertical: space.md }}>
        <Text role="caption" tone="muted">
          Couldn&apos;t load more.
        </Text>
        <LinkButton label="Try again" size="sm" onPress={() => void fetchNextPage()} />
      </View>
    ) : null;

  const inset = screen?.contentInset;

  return (
    <AnimatedFlashList<FeedItem>
      ref={listRef}
      testID="feed-list"
      data={shown ?? []}
      keyExtractor={(item) => item.key}
      getItemType={(item) => cardKindOf(item)}
      renderItem={renderItem}
      ListHeaderComponent={header}
      ListEmptyComponent={state ? <View style={{ paddingHorizontal: space.gutter }}>{state}</View> : null}
      ListFooterComponent={footer}
      onEndReached={onEndReached}
      onEndReachedThreshold={END_REACHED_THRESHOLD}
      onScroll={screen?.scrollHandler as never}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: inset?.top ?? 0, paddingBottom: (inset?.bottom ?? 0) + space.md }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={color.muted}
          colors={[color.skyInk]}
          progressBackgroundColor={color.card}
          progressViewOffset={screen?.navHeight}
        />
      }
    />
  );
}

/** The track and thumb measures of the kit's Segmented control, which this control looks like: 44 pt high, 3 pt around the thumb. */
const TRACK_HEIGHT = 44;
const TRACK_PAD = 3;
/** The kit's Segmented thumb slide, in milliseconds. */
const THUMB_MS = 300;

interface FeedTabsProps {
  tab: FeedTab;
  onChange: (next: FeedTab) => void;
  testID?: string;
}

/**
 * The Staff / Reviews control. It looks like the kit's `Segmented` (a track with a thumb that slides to the chosen segment, a
 * selection haptic on a new choice) but it speaks as tabs: each segment says "Staff, tab, 1 of 2" and "selected" when it is the
 * chosen one. `Segmented` is a group of radio buttons ("radio button, checked"), which is not what this is. The test ids are
 * `feed-tab-staff` and `feed-tab-reviews`.
 */
function FeedTabs({ tab, onChange, testID }: FeedTabsProps) {
  const theme = useTheme();
  const { color, reduceMotion } = theme;
  const [trackWidth, setTrackWidth] = useState(0);
  const segmentWidth = trackWidth > 0 ? (trackWidth - TRACK_PAD * 2) / FEED_TABS.length : 0;
  const index = Math.max(0, FEED_TABS.findIndex((option) => option.value === tab));
  const x = useSharedValue(0);
  const appear = useSharedValue(1);
  const placed = useRef(false);

  // The kit's Segmented motion: the thumb slides in 300 ms on the soft spring; under Reduce Motion it does not travel but fades in
  // at the new segment (Reduce Motion keeps fades, plan section 10). The first measurement places it.
  useEffect(() => {
    if (segmentWidth <= 0) return;
    const nextX = TRACK_PAD + index * segmentWidth;
    if (!placed.current) {
      placed.current = true;
      x.value = nextX;
    } else if (reduceMotion) {
      x.value = nextX;
      appear.value = 0;
      appear.value = withTiming(1, { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never });
    } else {
      x.value = withTiming(nextX, { duration: THUMB_MS, easing: easing.springSoft, reduceMotion: ReduceMotion.Never });
    }
  }, [index, segmentWidth, reduceMotion, x, appear]);

  const thumbStyle = useAnimatedStyle(() => ({ width: segmentWidth, opacity: appear.value, transform: [{ translateX: x.value }] }));

  return (
    <View
      testID={testID}
      onLayout={(event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: theme.isDark ? color.fill : color.fill2, borderRadius: theme.radius.seg }]}
    >
      <Animated.View
        testID={testID ? `${testID}-thumb` : undefined}
        pointerEvents="none"
        style={[
          styles.thumb,
          { backgroundColor: theme.isDark ? color.keyPressed : color.card, borderRadius: theme.radius.segThumb },
          theme.shadow.segThumb,
          thumbStyle,
        ]}
      />
      {FEED_TABS.map((option) => {
        const selected = option.value === tab;
        return (
          <PressableScale
            key={option.value}
            testID={`feed-tab-${option.value}`}
            // No role: the label already says "tab" and the position (see `feedTabSpokenLabel`); a role would say "tab" twice.
            accessibilityRole="none"
            accessibilityLabel={feedTabSpokenLabel(option.value)}
            accessibilityState={{ selected }}
            scaleTo={1}
            haptic={selected ? undefined : 'selection'}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={styles.segment}
          >
            <Text role="subhead" tone={selected ? 'lagoon' : 'muted'} style={styles.label}>
              {option.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', minHeight: TRACK_HEIGHT, paddingHorizontal: TRACK_PAD },
  thumb: { position: 'absolute', top: TRACK_PAD, bottom: TRACK_PAD, left: 0 },
  segment: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, minHeight: TRACK_HEIGHT },
  label: { textAlign: 'center' },
});
