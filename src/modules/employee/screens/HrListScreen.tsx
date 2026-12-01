import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { keepPreviousData } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import Animated from 'react-native-reanimated';

import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useApiInfiniteQuery } from '@/lib/query';
import {
  ActionSheet,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  Icon,
  LinkButton,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  SearchField,
  Segmented,
  Sheet,
  SkeletonRow,
  Spinner,
  Text,
  useScreenScroll,
  useTheme,
  type ErrorLike,
} from '@/ui';

import {
  DEFAULT_LIST_FILTERS,
  fetchEmployeePage,
  type EmployeeListFilters,
  type EmployeeListMeta,
  type ListStatus,
  type Verification,
} from '../api';
import { EmployeeCard } from '../components/EmployeeCard';
import { EmployeeRow } from '../components/EmployeeRow';
import { useBlockScreenCapture, useDebouncedValue, useEmployeeOptions, useListLayout, type ListLayout } from '../hooks';
import { employeeKeys } from '../keys';
import { useGo } from '../navigation';
import type { EmployeeListItem } from '../schemas';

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
 * `/m/employee`: the HR list for a person who holds `employee.hr`. A person who holds only `employee.hod` is sent on to
 * their own department's list; anyone else sees the "no access" state. (The server refuses the rest anyway.)
 */
export function HrListScreen() {
  useBlockScreenCapture();
  const hr = useCan('employee.hr');
  const hod = useCan('employee.hod');
  const me = useMe();
  const router = useRouter();
  const redirect = !hr && hod;

  useEffect(() => {
    if (redirect) router.replace('/m/employee/hod' as never);
  }, [redirect, router]);

  if (hr) return <HrList />;
  if (redirect || me === null) {
    return (
      <Screen testID="employee-entry" navBar={<NavBar title="Employees" largeTitle />}>
        <SkeletonRow count={4} leading="circle" card />
      </Screen>
    );
  }
  return (
    <Screen testID="employee-entry" navBar={<NavBar title="Employees" largeTitle />}>
      <ForbiddenState testID="employee-forbidden" />
    </Screen>
  );
}

function HrList() {
  const { space } = useTheme();
  const go = useGo();
  const me = useMe();
  const online = useIsOnline();
  const canDepartments = useCan('department.access');
  const [layout, setLayout] = useListLayout(me?.user.id);

  const [status, setStatus] = useState<ListStatus>('active');
  const [text, setText] = useState('');
  const [department, setDepartment] = useState('');
  const [verification, setVerification] = useState<Verification | ''>('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [departmentSheet, setDepartmentSheet] = useState(false);
  const moreRef = useRef<View>(null);
  const departmentChipRef = useRef<View>(null);

  const q = useDebouncedValue(text, SEARCH_DEBOUNCE_MS);
  const filters = useMemo<EmployeeListFilters>(
    () => ({ ...DEFAULT_LIST_FILTERS, status, q: q.trim(), department, verification }),
    [status, q, department, verification],
  );

  const options = useEmployeeOptions();
  const query = useApiInfiniteQuery<EmployeeListItem, EmployeeListMeta>(
    employeeKeys.list(filters),
    ({ cursor, signal }) => fetchEmployeePage(filters, cursor, signal),
    { persist: false, placeholderData: keepPreviousData },
  );

  const total = query.data?.pages[0]?.meta.total;
  const forbidden = query.data === undefined && query.isError && isForbidden(query.error);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner status="offline" /> : null}
      <SearchField
        testID="employee-search"
        value={text}
        onChange={setText}
        placeholder="Search by name, staff ID or position"
        accessibilityLabel="Search employees"
      />
      <Segmented
        testID="employee-status-filter"
        accessibilityLabel="Show employees who are"
        options={[
          { value: 'active', label: 'Active' },
          { value: 'inactive', label: 'Inactive' },
        ]}
        value={status}
        onChange={(next) => setStatus(next as ListStatus)}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Chip
          ref={departmentChipRef}
          label={department === '' ? 'Department' : department}
          icon="building"
          selected={department !== ''}
          onPress={() => setDepartmentSheet(true)}
          accessibilityHint="Choose a department to show"
        />
        <Chip
          label="Verified"
          selected={verification === 'verified'}
          onPress={() => setVerification((current) => (current === 'verified' ? '' : 'verified'))}
        />
        <Chip
          label="Unverified"
          selected={verification === 'unverified'}
          onPress={() => setVerification((current) => (current === 'unverified' ? '' : 'unverified'))}
        />
      </View>
      {typeof total === 'number' ? (
        <Text role="caption" tone="muted" testID="employee-total" accessibilityLiveRegion="polite">
          {total === 1 ? `1 ${status} person` : `${total} ${status} people`}
        </Text>
      ) : null}
    </View>
  );

  const actions = [
    ...(canDepartments ? [{ label: 'Departments', icon: 'building' as const, onPress: () => go('/m/department') }] : []),
    layout === 'list'
      ? { label: 'Cards layout', onPress: () => setLayout('cards') }
      : { label: 'List layout', onPress: () => setLayout('list') },
  ];

  return (
    <Screen
      testID="employee-list-screen"
      scroll="list"
      navBar={
        <NavBar
          title="Employees"
          largeTitle
          trailing={
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <GlassButton testID="employee-add" icon="plus" accessibilityLabel="New employee" onPress={() => go('/m/employee/new')} />
              <GlassButton
                testID="employee-more"
                ref={moreRef}
                label="•••"
                accessibilityLabel="More actions"
                onPress={() => setMenuOpen(true)}
              />
            </View>
          }
        />
      }
    >
      {forbidden ? (
        <ForbiddenState testID="employee-forbidden" />
      ) : (
        <ListBody
          query={query}
          layout={layout}
          header={header}
          empty={emptyCopy(filters)}
          onOpen={(person) => go(`/m/employee/${person.id}`)}
        />
      )}

      <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)} title="Employees" actions={actions} opener={moreRef} />
      <Sheet
        visible={departmentSheet}
        onClose={() => setDepartmentSheet(false)}
        title="Department"
        opener={departmentChipRef}
        detents={['fit', 'large']}
      >
        <DepartmentChoices
          departments={options.data?.departments ?? []}
          loading={options.isPending}
          selected={department}
          onPick={(next) => {
            setDepartment(next);
            setDepartmentSheet(false);
          }}
        />
      </Sheet>
    </Screen>
  );
}

function emptyCopy(filters: EmployeeListFilters): { title: string; message: string } {
  const filtered = filters.q !== '' || filters.department !== '' || filters.verification !== '';
  if (filtered) return { title: 'No one matches', message: 'Try a different search or clear a filter.' };
  return filters.status === 'inactive'
    ? { title: 'No inactive employees', message: 'People you deactivate will appear here.' }
    : { title: 'No employees yet', message: 'People you add will appear here.' };
}

interface DepartmentChoicesProps {
  departments: readonly string[];
  loading: boolean;
  selected: string;
  onPick: (department: string) => void;
}

function DepartmentChoices({ departments, loading, selected, onPick }: DepartmentChoicesProps) {
  const { color } = useTheme();
  if (loading && departments.length === 0) return <SkeletonRow count={4} leading="none" lines={1} card />;
  const tick = (value: string) => (selected === value ? <Icon name="check" size={22} color={color.skyInk} /> : undefined);
  return (
    <Card separatorInset={16}>
      <Row title="All departments" chevron={false} trailing={tick('')} accessibilityRole="radio" accessibilityState={{ checked: selected === '' }} onPress={() => onPick('')} />
      {departments.map((name) => (
        <Row
          key={name}
          title={name}
          chevron={false}
          trailing={tick(name)}
          accessibilityRole="radio"
          accessibilityState={{ checked: selected === name }}
          onPress={() => onPick(name)}
        />
      ))}
    </Card>
  );
}

interface ListBodyProps {
  query: ReturnType<typeof useApiInfiniteQuery<EmployeeListItem, EmployeeListMeta>>;
  layout: ListLayout;
  header: React.ReactElement;
  empty: { title: string; message: string };
  onOpen: (person: EmployeeListItem) => void;
}

function ListBody({ query, layout, header, empty, onOpen }: ListBodyProps) {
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
  const cards = layout === 'cards';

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
        testID="employee-list-error"
        title="Couldn't load employees"
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined) {
    state = <SkeletonRow testID="employee-list-skeleton" count={6} leading="circle" card />;
  } else {
    state = <EmptyState testID="employee-list-empty" title={empty.title} message={empty.message} icon="people" />;
  }

  const footer = isFetchingNextPage ? (
    <View testID="employee-list-more" accessible accessibilityLabel="Loading more" accessibilityState={{ busy: true }} style={{ alignItems: 'center', paddingVertical: space.lg }}>
      <Spinner size={20} color={color.muted} />
    </View>
  ) : isFetchNextPageError ? (
    <View testID="employee-list-more-error" style={{ alignItems: 'center', paddingVertical: space.md }}>
      <Text role="caption" tone="muted">
        Couldn&apos;t load more.
      </Text>
      <LinkButton label="Try again" size="sm" onPress={() => void fetchNextPage()} />
    </View>
  ) : null;

  const inset = screen?.contentInset;
  const List = screen ? AnimatedFlashList : FlashList;
  const side = cards ? space.gutter - space.xs : space.gutter;

  return (
    <List<EmployeeListItem>
      key={layout}
      testID="employee-list"
      data={items ?? []}
      numColumns={cards ? 2 : 1}
      keyExtractor={(person) => String(person.id)}
      renderItem={({ item }) =>
        cards ? (
          <View style={{ flex: 1, padding: space.xs }}>
            <EmployeeCard employee={item} onPress={() => onOpen(item)} />
          </View>
        ) : (
          <View style={{ paddingBottom: space.sm }}>
            <Card>
              <EmployeeRow employee={item} onPress={() => onOpen(item)} />
            </Card>
          </View>
        )
      }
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
        paddingHorizontal: side,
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
