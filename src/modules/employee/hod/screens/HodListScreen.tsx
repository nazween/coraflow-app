import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import Animated from 'react-native-reanimated';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useApiInfiniteQuery } from '@/lib/query';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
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
} from '@/ui';

import { EmployeeRow, useBlockScreenCapture, useDebouncedValue, useGo, type EmployeeListItem } from '../../shared';
import { fetchHodPage, type HodListMeta } from '../api';
import { BirthdaysCard } from '../components/BirthdaysCard';
import { hodKeys } from '../keys';
import { HOD_BIRTHDAYS, HOD_NEW, hodProfileRoute } from '../routes';

/** FlashList wrapped for Reanimated, so the NavBar can follow its scroll (`<Screen scroll="list">`). */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

/** How long the search waits after the last key before it asks the server. */
export const SEARCH_DEBOUNCE_MS = 300;
const END_REACHED_THRESHOLD = 0.5;

function isForbidden(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 403 || code === 'forbidden';
}

/**
 * `/m/employee/hod` (EMP-11): the Active people of the head of department's own department, with a search box and a
 * "Birthdays" card (the next three, opening the birthdays screen). A person without `employee.hod` sees the "no access" state
 * and nothing is asked of the server. The server scopes the list to the department; the app sends no department, status or role.
 */
export function HodListScreen() {
  useBlockScreenCapture();
  const hod = useCan('employee.hod');
  if (!hod) {
    return (
      <Screen testID="hod-list-screen" navBar={<NavBar title="Employees" largeTitle />}>
        <ForbiddenState testID="hod-forbidden" />
      </Screen>
    );
  }
  return <HodList />;
}

function emptyCopy(searching: boolean): { title: string; message: string } {
  return searching
    ? { title: 'No one matches', message: 'Try a different search.' }
    : { title: 'No employees yet', message: 'People you add to your department will appear here.' };
}

function HodList() {
  const { space } = useTheme();
  const go = useGo();
  const online = useIsOnline();
  const [text, setText] = useState('');
  const q = useDebouncedValue(text, SEARCH_DEBOUNCE_MS).trim();

  const query = useApiInfiniteQuery<EmployeeListItem, HodListMeta>(
    hodKeys.list(q),
    ({ cursor, signal }) => fetchHodPage(q, cursor, signal),
    { persist: false, placeholderData: keepPreviousData },
  );

  const total = query.data?.pages[0]?.meta.total;
  const forbidden = query.data === undefined && query.isError && isForbidden(query.error);
  const searching = text.trim() !== '';

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner status="offline" /> : null}
      <SearchField
        testID="hod-search"
        value={text}
        onChange={setText}
        placeholder="Search by name, staff ID or position"
        accessibilityLabel="Search employees"
      />
      {searching ? null : <BirthdaysCard onOpen={() => go(HOD_BIRTHDAYS)} />}
      {typeof total === 'number' ? (
        <Text role="caption" tone="muted" testID="hod-total" accessibilityLiveRegion="polite">
          {total === 1 ? '1 active person' : `${total} active people`}
        </Text>
      ) : null}
    </View>
  );

  return (
    <Screen
      testID="hod-list-screen"
      scroll="list"
      navBar={
        <NavBar
          title="Employees"
          largeTitle
          trailing={
            forbidden ? undefined : (
              <GlassButton testID="hod-add" icon="plus" accessibilityLabel="New employee" onPress={() => go(HOD_NEW)} />
            )
          }
        />
      }
    >
      {forbidden ? (
        <ForbiddenState testID="hod-forbidden" />
      ) : (
        <ListBody
          query={query}
          header={header}
          empty={emptyCopy(q !== '')}
          onOpen={(person) => go(hodProfileRoute(person.id))}
        />
      )}
    </Screen>
  );
}

interface ListBodyProps {
  query: ReturnType<typeof useApiInfiniteQuery<EmployeeListItem, HodListMeta>>;
  header: React.ReactElement;
  empty: { title: string; message: string };
  onOpen: (person: EmployeeListItem) => void;
}

function ListBody({ query, header, empty, onOpen }: ListBodyProps) {
  const { color, space } = useTheme();
  const screen = useScreenScroll();
  const client = useQueryClient();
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
      // The Birthdays card is part of the list's header, so pulling the list refreshes it too.
      await Promise.all([refetch(), client.refetchQueries({ queryKey: hodKeys.birthdays() })]);
    } finally {
      if (alive.current) setRefreshing(false);
    }
  }, [refetch, client]);

  let state: React.ReactElement | null;
  if (query.data === undefined && query.isError) {
    state = (
      <ErrorState
        testID="hod-list-error"
        title="Couldn't load employees"
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined) {
    state = <SkeletonRow testID="hod-list-skeleton" count={6} leading="circle" card />;
  } else {
    state = <EmptyState testID="hod-list-empty" title={empty.title} message={empty.message} icon="people" />;
  }

  const footer = isFetchingNextPage ? (
    <View
      testID="hod-list-more"
      accessible
      accessibilityLabel="Loading more"
      accessibilityState={{ busy: true }}
      style={{ alignItems: 'center', paddingVertical: space.lg }}
    >
      <Spinner size={20} color={color.muted} />
    </View>
  ) : isFetchNextPageError ? (
    <View testID="hod-list-more-error" style={{ alignItems: 'center', paddingVertical: space.md }}>
      <Text role="caption" tone="muted">
        Couldn&apos;t load more.
      </Text>
      <LinkButton label="Try again" size="sm" onPress={() => void fetchNextPage()} />
    </View>
  ) : null;

  const inset = screen?.contentInset;
  const List = screen ? AnimatedFlashList : FlashList;

  return (
    <List<EmployeeListItem>
      testID="hod-list"
      data={items ?? []}
      keyExtractor={(person) => String(person.id)}
      renderItem={({ item }) => (
        <View style={{ paddingBottom: space.sm }}>
          <Card>
            <EmployeeRow employee={item} onPress={() => onOpen(item)} />
          </Card>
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
