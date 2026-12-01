import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import Animated from 'react-native-reanimated';

import { isApiError } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  NavBar,
  OfflineBanner,
  Screen,
  SearchField,
  SkeletonRow,
  Text,
  toast,
  useScreenScroll,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { CategoryChips } from '../components/CategoryChips';
import { MenuRow, positionOf } from '../components/MenuRow';
import { ALL_CATEGORIES, inCategory, matchesSearch } from '../filter';
import { countLine, updatedLine } from '../format';
import { useFreedomMenu } from '../hooks';
import type { FreedomMenu, MenuItem } from '../types';

/** FlashList wrapped for Reanimated, so the NavBar can follow its scroll (`<Screen scroll="list">`). */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

/** What the server grants everyone: the key that lets the screen open at all. */
export const FREEDOM_MENU_ACCESS_CAP = 'freedom_menu.access';

/** What the price list says under its rows. */
export const FOOTNOTE = 'Prices are set by Finance and may change. Pay at the Freedom Shop counter.';

/** What the error card is told when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

const NO_ITEMS: readonly MenuItem[] = [];

/** Back to where the screen was opened from; with nothing under it (a link or a push), to the Home tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/home');
}

/**
 * Freedom Menu (FM-01): the Freedom Shop price list, read only. A large title with the line "Freedom Shop prices (USD) · updated
 * 12 Nov", a search field under it (name, unit or article number, case ignored), category chips with counts ("All" first), and one
 * row for each article with its price in one column at the right. Search and category work together and need no connection:
 * the phone filters the whole list. The last copy is saved on the phone, so the list reads offline, with a banner that says
 * so. A copy older than five minutes is read again when the screen opens.
 *
 * Rows are not buttons: nothing opens. Loading shows skeleton rows, a failed first load "Couldn't load the price list" with
 * "Try again", and a 403 (or no `freedom_menu.access`) the "no access" card with no retry.
 */
export function FreedomMenuScreen() {
  const allowed = useCan(FREEDOM_MENU_ACCESS_CAP);
  const online = useIsOnline();
  const query = useFreedomMenu({ enabled: allowed });

  const serverRefused = isApiError(query.error) && query.error.isForbidden();
  // A 403 is final: the person's access was taken away, so what is saved must stop showing too.
  const forbidden = !allowed || serverRefused;
  const menu = forbidden ? undefined : query.data?.data;

  const navBar = (
    <NavBar
      testID="freedom-menu-nav"
      title="Freedom Menu"
      largeTitle
      subtitle={forbidden ? undefined : updatedLine(menu)}
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
    />
  );

  return (
    <Screen testID="freedom-menu-screen" scroll="list" navBar={navBar}>
      <PriceList query={query} menu={menu} forbidden={forbidden} canAsk={allowed} online={online} />
    </Screen>
  );
}

interface PriceListProps {
  query: ReturnType<typeof useFreedomMenu>;
  menu: FreedomMenu | undefined;
  forbidden: boolean;
  /** False without `freedom_menu.access`: nothing is asked of the server then, not even on a pull. */
  canAsk: boolean;
  online: boolean;
}

function PriceList({ query, menu, forbidden, canAsk, online }: PriceListProps) {
  const { color, space } = useTheme();
  const screen = useScreenScroll();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState(ALL_CATEGORIES);
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const items = menu?.items ?? NO_ITEMS;
  // A category that is no longer in the list (the prices changed under the screen) falls back to "All".
  const category = menu?.categories.some((entry) => entry.name === picked) ? picked : ALL_CATEGORIES;
  const pool = useMemo(() => inCategory(items, category), [items, category]);
  const rows = useMemo(() => matchesSearch(pool, text), [pool, text]);
  const trimmed = text.trim();

  const { refetch } = query;
  const onRefresh = useCallback(() => {
    // `refetch()` ignores `enabled: false`, so without the capability a pull must not reach it.
    if (!canAsk) return;
    // A pull offline starts nothing: say why, and let the spinner go.
    requireOnline(
      () => {
        setRefreshing(true);
        void refetch().finally(() => {
          if (alive.current) setRefreshing(false);
        });
      },
      { toast },
    );
  }, [canAsk, refetch]);

  const clearSearch = () => setText('');

  // --- what shows in place of rows ----------------------------------------------------------------------------------

  let state: React.ReactElement | null;
  if (forbidden) {
    state = <ForbiddenState testID="freedom-menu-forbidden" action={{ label: 'Go back', onPress: leave }} />;
  } else if (menu === undefined && query.isError) {
    state = (
      <ErrorState
        testID="freedom-menu-error"
        title="Couldn't load the price list"
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (menu === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, and a skeleton that never ends would say nothing.
    state = (
      <ErrorState
        testID="freedom-menu-offline-empty"
        title="Couldn't load the price list"
        error={OFFLINE}
        onRetry={() => void refetch()}
        retrying={false}
      />
    );
  } else if (menu === undefined) {
    state = <SkeletonRow testID="freedom-menu-skeleton" count={8} leading="none" lines={2} card />;
  } else if (menu.items.length === 0) {
    state = (
      <EmptyState
        testID="freedom-menu-empty"
        icon="menu"
        tone="fill"
        title="No prices yet"
        message="The price list is empty right now. Check back later."
      />
    );
  } else {
    state = (
      <EmptyState
        testID="freedom-menu-no-match"
        icon="search"
        tone="fill"
        title={trimmed === '' ? 'Nothing to show' : `No items match “${trimmed}”`}
        message={
          category === ALL_CATEGORIES
            ? 'Try the name of the item, its size or its article number.'
            : `Nothing in ${category} matches. Try another word, or choose All.`
        }
        action={trimmed === '' ? undefined : { label: 'Clear search', onPress: clearSearch }}
      />
    );
  }

  // --- above and below the rows -------------------------------------------------------------------------------------

  const ready = menu !== undefined && !forbidden;
  const showControls = ready && menu.items.length > 0;
  const showBanner = ready && !online;
  const counting = showControls && trimmed !== '' && rows.length > 0;
  // "Offline · saved 09:12": when this copy was fetched, in Maldives time.
  const savedAt = query.dataUpdatedAt > 0 ? formatTime(query.dataUpdatedAt) : '';

  const header =
    showBanner || showControls ? (
      <View>
        {showBanner ? (
          <OfflineBanner
            testID="freedom-menu-offline"
            status="offline"
            asOf={savedAt === '' ? undefined : savedAt}
            style={{ marginBottom: space.md }}
          />
        ) : null}
        {showControls ? (
          <>
            <SearchField
              testID="freedom-menu-search"
              value={text}
              onChange={setText}
              placeholder={`Search ${menu.total} ${menu.total === 1 ? 'item' : 'items'}`}
              accessibilityLabel="Search the Freedom Menu"
              style={{ marginBottom: space.md }}
            />
            <CategoryChips categories={menu.categories} total={menu.total} selected={category} onSelect={setPicked} />
            <Text
              role="caption"
              tone="muted"
              accessibilityLiveRegion="polite"
              testID="freedom-menu-count"
              style={counting ? { marginHorizontal: space.xs, marginBottom: space.md } : { height: 0, width: 0, overflow: 'hidden' }}
            >
              {counting ? countLine(rows.length, pool.length) : ''}
            </Text>
          </>
        ) : null}
      </View>
    ) : null;

  const footer = ready ? (
    <Text role="caption" tone="muted" testID="freedom-menu-footnote" style={{ marginTop: space.md, marginHorizontal: space.xs }}>
      {FOOTNOTE}
    </Text>
  ) : null;

  const inset = screen?.contentInset;
  const List = screen ? AnimatedFlashList : FlashList;
  const currency = menu?.currency ?? 'USD';
  const shown = ready ? rows : NO_ITEMS;

  return (
    <List<MenuItem>
      testID="freedom-menu-list"
      data={shown as MenuItem[]}
      extraData={currency}
      keyExtractor={(item) => item.id}
      renderItem={({ item, index }) => <MenuRow item={item} currency={currency} position={positionOf(index, shown.length)} />}
      ListHeaderComponent={header}
      ListEmptyComponent={state}
      ListFooterComponent={footer}
      onScroll={screen?.scrollHandler as never}
      scrollEventThrottle={screen ? 16 : undefined}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{
        paddingHorizontal: space.gutter,
        paddingTop: inset?.top ?? 0,
        paddingBottom: (inset?.bottom ?? 0) + space.xl,
      }}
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
