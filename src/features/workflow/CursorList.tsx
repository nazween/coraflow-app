import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, View, type StyleProp, type ViewStyle } from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import Animated from 'react-native-reanimated';

import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LinkButton,
  SkeletonRow,
  Spinner,
  Text,
  useScreenScroll,
  useTheme,
  type ErrorLike,
  type IconName,
  type SkeletonLeading,
} from '@/ui';
import { useApiInfiniteQuery, type ApiFetched, type ApiInfiniteQueryOptions, type CursorPageMeta, type ModuleQueryKey } from '@/lib/query';

/** FlashList wrapped for Reanimated, so that a Screen's NavBar can follow the scroll (`scroll="list"`). */
const ReanimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

/** How near the end of the list (as a share of its height) the next page is asked for. */
const END_REACHED_THRESHOLD = 0.5;

export interface CursorListProps<T> {
  /** The query key, starting with the module id: `exitPassKeys.list({ status })`. */
  queryKey: ModuleQueryKey;
  /**
   * Fetches one page (plan 5.4): `cursor` is undefined for the first page. Answer `{ data, meta: { next_cursor } }`, as the
   * API client does (`api.get<T[], CursorMeta>(path, { query: { cursor }, signal })`); the paging ends when `next_cursor`
   * is null or `has_more` is false. Pass `signal` on to the client so a list that leaves the screen is cancelled. The list
   * does not import the API client: the fetcher is yours.
   */
  fetchPage: (cursor: string | undefined, signal: AbortSignal) => Promise<ApiFetched<T[], CursorPageMeta>>;
  renderItem: ListRenderItem<T>;
  keyExtractor: (item: T, index: number) => string;
  /** How many skeleton rows show while the first page loads. Default 6. */
  skeletonCount?: number;
  /** The shape of the skeleton rows' left part. Default "circle" (a person). */
  skeletonLeading?: SkeletonLeading;
  /** Said when the list has no rows. */
  empty: { title: string; message?: string; icon?: IconName };
  /** The headline of the error card. Default "Couldn't load this". */
  errorTitle?: string;
  /** Above the rows, in every state: a segmented control, a hint, a count. It scrolls with the list. */
  header?: React.ReactNode;
  /** Between two rows. */
  ItemSeparatorComponent?: React.ComponentType | null;
  /**
   * Padding of the list's content. The list adds 16 pt at the sides (so a row, a card and the states line up with the
   * header), plus the NavBar and tab bar room when it sits in a `<Screen scroll="list">`.
   */
  contentContainerStyle?: { paddingTop?: number; paddingBottom?: number; paddingHorizontal?: number };
  /** Options of the query: `persist: false`, `enabled`, `refetchInterval`. */
  queryOptions?: ApiInfiniteQueryOptions<T, CursorPageMeta, Error>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** What the error card is told when the phone is offline and nothing is cached: it says "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

function isForbidden(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 403 || code === 'forbidden';
}

/**
 * A list that pages by cursor (plan 5.4) on FlashList and `useApiInfiniteQuery`. Every state of plan 9.6 is here:
 *  - loading: skeleton rows with the real footprint;
 *  - empty: `EmptyState` with your words;
 *  - error: `ErrorState` with "Try again" (also when the phone is offline and nothing is cached yet);
 *  - 403: `ForbiddenState`, with no retry;
 *  - pull to refresh, and the next page when the list nears its end (a spinner, or "Couldn't load more" with a retry).
 * Rows already loaded stay on screen while a refresh runs or fails, with one exception: a 403 is final, so the cached rows
 * are taken away and `ForbiddenState` shows (the person's access was removed; the cache is kept for 24 h and must not go
 * on showing what they may no longer see). Offline is the app's one banner, so the cached rows simply stay visible.
 *
 *     <CursorList
 *       queryKey={exitPassKeys.list({ status })}
 *       fetchPage={(cursor, signal) => api.get<Pass[], CursorMeta>('/exit-passes', { query: { cursor, status }, signal })}
 *       renderItem={({ item }) => <PassRow pass={item} />}
 *       keyExtractor={(pass) => String(pass.id)}
 *       empty={{ title: 'All caught up', message: 'New exit passes will appear here.' }}
 *     />
 */
export function CursorList<T>({
  queryKey,
  fetchPage,
  renderItem,
  keyExtractor,
  skeletonCount = 6,
  skeletonLeading = 'circle',
  empty,
  errorTitle,
  header,
  ItemSeparatorComponent,
  contentContainerStyle,
  queryOptions,
  style,
  testID = 'cursor-list',
}: CursorListProps<T>) {
  const { color, space } = useTheme();
  const screen = useScreenScroll();
  const query = useApiInfiniteQuery<T>(queryKey, ({ cursor, signal }) => fetchPage(cursor, signal), queryOptions);
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // A 403 is final whatever is cached; any other failed refresh keeps the rows that are already there.
  const forbidden = query.isError && isForbidden(query.error);
  const items = forbidden ? undefined : query.data?.items;
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = query;

  const onEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      if (alive.current) setRefreshing(false);
    }
  }, [refetch]);

  // What shows in place of rows. FlashList draws it only while there are none.
  let state: React.ReactElement | null;
  if (forbidden) {
    state = <ForbiddenState testID={`${testID}-forbidden`} />;
  } else if (query.data === undefined && query.isError) {
    state = (
      <ErrorState
        testID={`${testID}-error`}
        title={errorTitle}
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing cached: the query waits for the connection, and a skeleton that never ends would say nothing.
    state = (
      <ErrorState
        testID={`${testID}-offline`}
        title={errorTitle}
        error={OFFLINE}
        onRetry={() => void refetch()}
      />
    );
  } else if (query.data === undefined) {
    state = <SkeletonRow testID={`${testID}-skeleton`} count={skeletonCount} leading={skeletonLeading} card />;
  } else {
    state = <EmptyState testID={`${testID}-empty`} title={empty.title} message={empty.message} icon={empty.icon} />;
  }

  const footer = forbidden ? null : isFetchingNextPage ? (
    <View
      testID={`${testID}-more`}
      accessible
      accessibilityLabel="Loading more"
      accessibilityState={{ busy: true }}
      style={{ alignItems: 'center', paddingVertical: space.lg }}
    >
      <Spinner size={20} color={color.muted} />
    </View>
  ) : isFetchNextPageError ? (
    <View testID={`${testID}-more-error`} style={{ alignItems: 'center', paddingVertical: space.md }}>
      <Text role="caption" tone="muted">
        Couldn&apos;t load more.
      </Text>
      <LinkButton label="Try again" size="sm" onPress={() => void fetchNextPage()} />
    </View>
  ) : null;

  const inset = screen?.contentInset;
  const List = screen ? ReanimatedFlashList : FlashList;

  return (
    <View style={[{ flex: 1 }, style]}>
      <List<T>
        testID={testID}
        data={items ?? []}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ItemSeparatorComponent={ItemSeparatorComponent}
        ListHeaderComponent={header ? <>{header}</> : undefined}
        ListEmptyComponent={state}
        ListFooterComponent={footer}
        onEndReached={onEndReached}
        onEndReachedThreshold={END_REACHED_THRESHOLD}
        onScroll={screen?.scrollHandler as never}
        scrollEventThrottle={screen ? 16 : undefined}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: contentContainerStyle?.paddingHorizontal ?? space.gutter,
          paddingTop: (inset?.top ?? 0) + (contentContainerStyle?.paddingTop ?? 0),
          paddingBottom: (inset?.bottom ?? 0) + (contentContainerStyle?.paddingBottom ?? 0),
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={color.muted}
            colors={[color.skyInk]}
            progressBackgroundColor={color.card}
            progressViewOffset={screen?.navHeight ?? 0}
          />
        }
      />
    </View>
  );
}
