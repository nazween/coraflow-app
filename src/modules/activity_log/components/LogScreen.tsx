import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { keepPreviousData } from '@tanstack/react-query';
import Animated from 'react-native-reanimated';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useApiInfiniteQuery, type CursorPageMeta, type ModuleQueryKey } from '@/lib/query';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  LinkButton,
  NavBar,
  OfflineBanner,
  Screen,
  SearchField,
  SkeletonRow,
  Spinner,
  Text,
  useScreenScroll,
  useTheme,
  type ErrorLike,
  type IconName,
} from '@/ui';

import { SEARCH_MAX_LENGTH, type LogPage } from '../api';
import { SEARCH_DEBOUNCE_MS, isForbiddenError, useBlockScreenCapture, useDebouncedValue, useGoBack } from '../hooks';

/** FlashList wrapped for Reanimated, so the NavBar can follow its scroll (`<Screen scroll="list">`). */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

const END_REACHED_THRESHOLD = 0.5;

/** Everything that tells the two logs apart. A log screen is `<LogScreen config={...} />`. */
export interface LogScreenConfig<T extends { id: number }> {
  /** Prefix of every testID of the screen: "user-log" gives "user-log-screen", "user-log-list", "user-log-search". */
  testID: string;
  /** The NavBar's large title. */
  title: string;
  /** The search field's hint, and its accessibility label. */
  searchPlaceholder: string;
  searchLabel: string;
  /** "Couldn't load the user activity log". */
  loadErrorTitle: string;
  /** What an empty log says, and what a search that matches nothing says. */
  empty: { title: string; message: string; icon: IconName };
  noMatch: { title: string; message: string };
  /** The query key for one search text (already trimmed; empty means no search). */
  listKey: (q: string) => ModuleQueryKey;
  /** One page: the rows and the paging meta. */
  fetchPage: (q: string, cursor: string | undefined, signal: AbortSignal) => Promise<LogPage<T>>;
  /** One row. */
  renderRow: (item: T) => React.ReactElement;
}

/** Where Back goes when the screen was the first of its stack: the list of logs. */
const LOGS_HOME = '/m/activity_log';

/**
 * A log screen: a search field over an infinite list, newest row first, one Card per row. It is the same for the user
 * activity log and the sign-in log; only the row, the endpoint and the words differ (`config`).
 *
 * Search waits 300 ms after the last key, then asks the server for the text as `q` and starts again from the newest row;
 * the rows already on screen stay until the answer arrives. Reaching the end of the list asks for the next page with the
 * cursor the server gave. Pull to refresh starts again from the top. The screen needs `activity_log.access` (the server
 * refuses everyone else, and a 403 shows the same "no access" card). It blocks screenshots and keeps its answers off
 * the disk, because the logs hold names, email addresses and phone numbers.
 */
export function LogScreen<T extends { id: number }>({ config }: { config: LogScreenConfig<T> }) {
  useBlockScreenCapture();
  const { space } = useTheme();
  const allowed = useCan('activity_log.access');
  const goBack = useGoBack(LOGS_HOME);
  const online = useIsOnline();
  const [text, setText] = useState('');
  const q = useDebouncedValue(text, SEARCH_DEBOUNCE_MS).trim();

  const query = useApiInfiniteQuery<T, CursorPageMeta>(
    config.listKey(q),
    ({ cursor, signal }) => config.fetchPage(q, cursor, signal),
    { persist: false, enabled: allowed, placeholderData: keepPreviousData },
  );

  const forbidden = !allowed || (query.data === undefined && query.isError && isForbiddenError(query.error));
  const navBar = <NavBar testID={`${config.testID}-nav`} title={config.title} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;

  if (forbidden) {
    return (
      <Screen testID={`${config.testID}-screen`} navBar={navBar}>
        <Group>
          <ForbiddenState testID={`${config.testID}-forbidden`} />
        </Group>
      </Screen>
    );
  }

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner status="offline" /> : null}
      <SearchField
        testID={`${config.testID}-search`}
        value={text}
        onChange={setText}
        placeholder={config.searchPlaceholder}
        accessibilityLabel={config.searchLabel}
        maxLength={SEARCH_MAX_LENGTH}
        autoCapitalize="none"
        autoCorrect={false}
      />
    </View>
  );

  return (
    <Screen testID={`${config.testID}-screen`} scroll="list" navBar={navBar}>
      <LogList config={config} query={query} header={header} filtered={q !== ''} />
    </Screen>
  );
}

interface LogListProps<T extends { id: number }> {
  config: LogScreenConfig<T>;
  query: ReturnType<typeof useApiInfiniteQuery<T, CursorPageMeta>>;
  header: React.ReactElement;
  filtered: boolean;
}

function LogList<T extends { id: number }>({ config, query, header, filtered }: LogListProps<T>) {
  const { color, space } = useTheme();
  const screen = useScreenScroll();
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = query;
  const items = query.data?.items;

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

  let state: React.ReactElement | null;
  if (query.data === undefined && query.isError) {
    state = (
      <ErrorState
        testID={`${config.testID}-error`}
        title={config.loadErrorTitle}
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    state = (
      <ErrorState
        testID={`${config.testID}-offline-empty`}
        title={config.loadErrorTitle}
        error={{ code: 'network', status: 0 }}
        onRetry={() => void refetch()}
        retrying={false}
      />
    );
  } else if (query.data === undefined) {
    state = <SkeletonRow testID={`${config.testID}-skeleton`} count={6} leading="none" lines={2} card />;
  } else if (filtered) {
    state = <EmptyState testID={`${config.testID}-empty`} icon="search" tone="fill" title={config.noMatch.title} message={config.noMatch.message} />;
  } else {
    state = (
      <EmptyState
        testID={`${config.testID}-empty`}
        icon={config.empty.icon}
        tone="fill"
        title={config.empty.title}
        message={config.empty.message}
      />
    );
  }

  const footer = isFetchingNextPage ? (
    <View
      testID={`${config.testID}-more`}
      accessible
      accessibilityLabel="Loading more"
      accessibilityState={{ busy: true }}
      style={{ alignItems: 'center', paddingVertical: space.lg }}
    >
      <Spinner size={20} color={color.muted} />
    </View>
  ) : isFetchNextPageError ? (
    <View testID={`${config.testID}-more-error`} style={{ alignItems: 'center', paddingVertical: space.md }}>
      <Text role="caption" tone="muted">
        Couldn&apos;t load more.
      </Text>
      <LinkButton label="Try again" size="sm" onPress={() => void fetchNextPage()} />
    </View>
  ) : null;

  const inset = screen?.contentInset;
  const List = screen ? AnimatedFlashList : FlashList;

  return (
    <List<T>
      testID={`${config.testID}-list`}
      data={items ?? []}
      keyExtractor={(item) => String(item.id)}
      renderItem={({ item }) => (
        <View style={{ paddingBottom: space.sm }}>
          <Card>{config.renderRow(item)}</Card>
        </View>
      )}
      ListHeaderComponent={header}
      ListEmptyComponent={state}
      ListFooterComponent={footer}
      onEndReached={onEndReached}
      onEndReachedThreshold={END_REACHED_THRESHOLD}
      onScroll={screen?.scrollHandler as never}
      scrollEventThrottle={screen ? 16 : undefined}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingHorizontal: space.gutter,
        paddingTop: inset?.top ?? 0,
        paddingBottom: (inset?.bottom ?? 0) + space.xl,
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
          tintColor={color.muted}
          colors={[color.skyInk]}
          progressViewOffset={screen?.navHeight}
        />
      }
    />
  );
}
