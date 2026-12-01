import { FlashList } from '@shopify/flash-list';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { useIsOnline } from '@/lib/net';
import {
  ACTION_BAR_BOTTOM,
  ActionSheet,
  Banner,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  FloatingActionBar,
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
  confirm,
  haptic,
  toast,
  useScreenScroll,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { setBulk, tooManyPeopleMessage, writeFailureMessage } from '../api';
import { ChoiceSheet } from '../components/ChoiceSheet';
import { AccessGate, PERMISSIONS_ROUTE, SETTINGS_ROUTE, useGo, useGoBack } from '../components/Frame';
import { FlagPickerSheet } from '../components/FlagPickerSheet';
import { PersonRow } from '../components/PersonRow';
import { StatsHeader } from '../components/StatsHeader';
import { isForbidden, refreshPermissions, useCatalog, useDebouncedValue, usePeople, useStats } from '../hooks';
import { MAX_BULK_PEOPLE, changeQuestion, describePermissions, hasFilters, peopleCount, type PeopleFilters, type Person } from '../schemas';
import { pickedIds, usePermissionSelection } from '../selection';

/** FlashList wrapped for Reanimated, so the NavBar can follow its scroll (`<Screen scroll="list">`). */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as typeof FlashList;

/** How long the search waits after the last key before it asks the server. */
export const SEARCH_DEBOUNCE_MS = 300;
const END_REACHED_THRESHOLD = 0.5;

/** The glass bar is 54 pt buttons with 8 pt of padding around them; the list leaves that room (and its offset) at the end. */
const BAR_HEIGHT = 70;

type PickerKind = 'department' | 'role' | 'permission';

export interface PermissionsScreenProps {
  /** Opens in select mode (the Templates screen sends people here to choose who gets a template). */
  startSelecting?: boolean;
}

/**
 * `/m/settings/permissions`: who holds which of the 18 permissions. A stats header, search, chips for department, role and
 * "has permission", and a row per person with the number of permissions that are on, page by page. A tap opens the person;
 * a long press (or "Select") starts select mode, where a glass bar offers "Set permissions" and "Apply template" for the
 * picked people.
 */
export function PermissionsScreen({ startSelecting = false }: PermissionsScreenProps) {
  return (
    <AccessGate title="Permissions" backTo={SETTINGS_ROUTE} backLabel="Back to Settings">
      <PermissionsList startSelecting={startSelecting} />
    </AccessGate>
  );
}

function PermissionsList({ startSelecting }: { startSelecting: boolean }) {
  const { space } = useTheme();
  const go = useGo();
  const back = useGoBack(SETTINGS_ROUTE);
  const online = useIsOnline();
  const client = useQueryClient();

  const [text, setText] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState('');
  const [hasPermission, setHasPermission] = useState('');
  const [picker, setPicker] = useState<PickerKind | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [setOpen, setSetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const moreRef = useRef<View>(null);
  const departmentChip = useRef<View>(null);
  const roleChip = useRef<View>(null);
  const permissionChip = useRef<View>(null);

  const selecting = usePermissionSelection((state) => state.selecting);
  const picked = usePermissionSelection((state) => state.picked);
  const ids = useMemo(() => pickedIds(picked), [picked]);
  const over = ids.length > MAX_BULK_PEOPLE;

  // Select mode belongs to this screen: it starts when asked to, and it is forgotten when the screen goes.
  useEffect(() => {
    if (startSelecting) usePermissionSelection.getState().start();
  }, [startSelecting]);
  useEffect(() => () => usePermissionSelection.getState().stop(), []);

  const search = useDebouncedValue(text, SEARCH_DEBOUNCE_MS);
  const filters = useMemo<PeopleFilters>(() => ({ search: search.trim(), department, role, hasPermission }), [search, department, role, hasPermission]);

  const catalog = useCatalog();
  const stats = useStats();
  const people = usePeople(filters);
  const flags = useMemo(() => catalog.data?.flags ?? [], [catalog.data]);
  const items = people.data?.items;
  const total = people.data?.pages[0]?.meta.total;
  // Right after a search or chip change the list still shows the previous filter's rows until the new page arrives. Those
  // rows must not be picked by "Select all", and their total is not the new match count.
  const stale = people.isPlaceholderData;
  const forbidden = people.data === undefined && people.isError && isForbidden(people.error);
  const flagLabel = flags.find((flag) => flag.key === hasPermission)?.label ?? hasPermission;

  const guard = (): boolean => {
    if (ids.length === 0) return false;
    if (over) {
      haptic('warning');
      toast({ message: tooManyPeopleMessage(ids.length), tone: 'danger' });
      return false;
    }
    return true;
  };

  const submit = async (permissions: Record<string, boolean>) => {
    const question = changeQuestion(ids.length);
    const yes = await confirm({
      title: question,
      message: `${describePermissions(permissions, flags)} Everything else stays as it is.`,
      confirmLabel: question.replace(/\?$/, ''),
    });
    if (!yes) return;
    setBusy(true);
    try {
      const answer = await setBulk(ids, permissions);
      toast({ message: `Updated ${peopleCount(answer.updated)}.` });
      setSetOpen(false);
      usePermissionSelection.getState().stop();
      void refreshPermissions(client);
    } catch (error) {
      haptic('error');
      toast({ message: writeFailureMessage(error), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const open = (person: Person) => {
    if (selecting) usePermissionSelection.getState().toggle(person.id);
    else go(`${PERMISSIONS_ROUTE}/user/${person.id}`);
  };

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner status="offline" /> : null}
      <StatsHeader stats={stats.data} flags={flags} loading={stats.isPending} failed={stats.isError} onRetry={() => void stats.refetch()} />
      <SearchField testID="permissions-search" value={text} onChange={setText} placeholder="Search by name or staff ID" accessibilityLabel="Search people" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Chip
          ref={departmentChip}
          label={department === '' ? 'Department' : department}
          icon="building"
          selected={department !== ''}
          onPress={() => setPicker('department')}
          accessibilityHint="Choose a department to show"
        />
        <Chip
          ref={roleChip}
          label={role === '' ? 'Role' : role}
          icon="shield"
          selected={role !== ''}
          onPress={() => setPicker('role')}
          accessibilityHint="Choose a role to show"
        />
        <Chip
          ref={permissionChip}
          label={hasPermission === '' ? 'Has permission' : flagLabel}
          icon="key"
          selected={hasPermission !== ''}
          onPress={() => setPicker('permission')}
          accessibilityHint="Choose a permission to show only people who have it"
        />
      </View>
      {hasFilters(filters) && typeof total === 'number' && !stale ? (
        <Text role="caption" tone="muted" testID="permissions-match-count" accessibilityLiveRegion="polite">
          {total === 1 ? '1 person matches' : `${total} people match`}
        </Text>
      ) : null}
      {selecting ? (
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text role="subhead" tone="lagoon" testID="permissions-selected-count" accessibilityLiveRegion="polite">
              {ids.length === 0 ? 'Select people' : `${ids.length} selected`}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <LinkButton
                testID="permissions-select-all"
                label="Select all"
                size="sm"
                disabled={stale || !items || items.length === 0}
                onPress={() => {
                  if (!stale) usePermissionSelection.getState().pickAll((items ?? []).map((person) => person.id));
                }}
                accessibilityHint="Picks everyone loaded so far"
              />
              {ids.length > 0 ? <LinkButton testID="permissions-clear" label="Clear" size="sm" onPress={() => usePermissionSelection.getState().clear()} /> : null}
            </View>
          </View>
          {over ? <Banner testID="permissions-limit" tone="warn" title={tooManyPeopleMessage(ids.length)} /> : null}
        </View>
      ) : null}
    </View>
  );

  const menu = [
    { label: 'Change by department or role', icon: 'people' as const, onPress: () => go(`${PERMISSIONS_ROUTE}/by-filter`) },
    { label: 'Templates', icon: 'clip' as const, onPress: () => go(`${PERMISSIONS_ROUTE}/templates`) },
  ];

  return (
    <Screen
      testID="permissions-screen"
      scroll="list"
      navBar={
        <NavBar
          title="Permissions"
          largeTitle
          subtitle="Who can do what"
          leading={{ icon: 'chev-l', label: 'Back to Settings', onPress: back }}
          trailing={
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <GlassButton
                testID="permissions-select"
                label={selecting ? 'Done' : 'Select'}
                accessibilityLabel={selecting ? 'Done selecting' : 'Select people'}
                onPress={() => (selecting ? usePermissionSelection.getState().stop() : usePermissionSelection.getState().start())}
              />
              <GlassButton testID="permissions-more" ref={moreRef} label="•••" accessibilityLabel="More actions" onPress={() => setMenuOpen(true)} />
            </View>
          }
        />
      }
    >
      {forbidden ? (
        <ForbiddenState testID="permissions-forbidden-list" />
      ) : (
        <ListBody
          query={people}
          header={header}
          selecting={selecting}
          picked={picked}
          empty={emptyCopy(filters)}
          onOpen={open}
          onHold={(person) => usePermissionSelection.getState().start(person.id)}
          onRefresh={() => Promise.all([people.refetch(), stats.refetch()])}
        />
      )}

      {selecting ? (
        <FloatingActionBar
          testID="permissions-bar"
          primary={{ label: 'Set permissions', onPress: () => guard() && setSetOpen(true), disabled: ids.length === 0 || !online, loading: busy }}
          secondary={{ label: 'Apply template', onPress: () => guard() && go(`${PERMISSIONS_ROUTE}/templates`), disabled: ids.length === 0 || !online || busy }}
        />
      ) : null}

      <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)} title="Permissions" actions={menu} opener={moreRef} />

      <ChoiceSheet
        testID="permissions-department-sheet"
        visible={picker === 'department'}
        onClose={() => setPicker(null)}
        title="Department"
        noneLabel="All departments"
        options={(catalog.data?.departments ?? []).map((name) => ({ value: name, label: name }))}
        selected={department}
        loading={catalog.isPending}
        opener={departmentChip}
        onPick={(value) => {
          setDepartment(value);
          setPicker(null);
        }}
      />
      <ChoiceSheet
        testID="permissions-role-sheet"
        visible={picker === 'role'}
        onClose={() => setPicker(null)}
        title="Role"
        noneLabel="All roles"
        options={(catalog.data?.roles ?? []).map((name) => ({ value: name, label: name }))}
        selected={role}
        loading={catalog.isPending}
        opener={roleChip}
        onPick={(value) => {
          setRole(value);
          setPicker(null);
        }}
      />
      <ChoiceSheet
        testID="permissions-permission-sheet"
        visible={picker === 'permission'}
        onClose={() => setPicker(null)}
        title="Has permission"
        subtitle="Show only people who have it"
        noneLabel="Any permission"
        options={flags.map((flag) => ({ value: flag.key, label: flag.label }))}
        selected={hasPermission}
        loading={catalog.isPending}
        opener={permissionChip}
        onPick={(value) => {
          setHasPermission(value);
          setPicker(null);
        }}
      />

      <FlagPickerSheet
        testID="permissions-set-sheet"
        visible={setOpen}
        onClose={() => setSetOpen(false)}
        flags={flags}
        loading={catalog.isPending}
        title="Set permissions"
        subtitle={`For ${peopleCount(ids.length)}`}
        submitLabel="Review change"
        disabled={!online || busy}
        onSubmit={(permissions) => void submit(permissions)}
      />
    </Screen>
  );
}

function emptyCopy(filters: PeopleFilters): { title: string; message: string } {
  return hasFilters(filters)
    ? { title: 'No one matches', message: 'Try a different search or clear a filter.' }
    : { title: 'No people yet', message: 'People you add will appear here.' };
}

interface ListBodyProps {
  query: ReturnType<typeof usePeople>;
  header: React.ReactElement;
  selecting: boolean;
  picked: Record<number, true>;
  empty: { title: string; message: string };
  onOpen: (person: Person) => void;
  onHold: (person: Person) => void;
  /** Pull to refresh: the list and the stats header together. */
  onRefresh: () => Promise<unknown>;
}

function ListBody({ query, header, selecting, picked, empty, onOpen, onHold, onRefresh: refreshAll }: ListBodyProps) {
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
  const extra = useMemo(() => ({ selecting, picked }), [selecting, picked]);

  const onEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      if (alive.current) setRefreshing(false);
    }
  }, [refreshAll]);

  let state: React.ReactElement | null;
  if (query.data === undefined && query.isError) {
    state = (
      <ErrorState
        testID="permissions-list-error"
        title="Couldn't load people"
        error={query.error as ErrorLike}
        onRetry={() => void refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.data === undefined && query.fetchStatus === 'paused') {
    // No connection and nothing saved: say so, with "Try again", instead of a skeleton that never ends.
    state = (
      <ErrorState
        testID="permissions-list-error"
        title="Couldn't load people"
        error={{ code: 'network', status: 0 }}
        onRetry={() => void refetch()}
        retrying={false}
      />
    );
  } else if (query.data === undefined) {
    state = <SkeletonRow testID="permissions-list-skeleton" count={6} leading="circle" card />;
  } else {
    state = <EmptyState testID="permissions-list-empty" title={empty.title} message={empty.message} icon="people" />;
  }

  const footer = isFetchingNextPage ? (
    <View testID="permissions-list-more" accessible accessibilityLabel="Loading more" accessibilityState={{ busy: true }} style={{ alignItems: 'center', paddingVertical: space.lg }}>
      <Spinner size={20} color={color.muted} />
    </View>
  ) : isFetchNextPageError ? (
    <View testID="permissions-list-more-error" style={{ alignItems: 'center', paddingVertical: space.md }}>
      <Text role="caption" tone="muted">
        Couldn&apos;t load more.
      </Text>
      <LinkButton label="Try again" size="sm" onPress={() => void fetchNextPage()} />
    </View>
  ) : null;

  const inset = screen?.contentInset;
  const List = screen ? AnimatedFlashList : FlashList;

  return (
    <List<Person>
      testID="permissions-list"
      data={items ?? []}
      extraData={extra}
      keyExtractor={(person) => String(person.id)}
      renderItem={({ item }) => (
        <View style={{ paddingBottom: space.sm }}>
          <Card>
            <PersonRow person={item} selecting={selecting} selected={picked[item.id] === true} onPress={() => onOpen(item)} onLongPress={() => onHold(item)} />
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
        paddingBottom: (inset?.bottom ?? 0) + space.xl + (selecting ? ACTION_BAR_BOTTOM + BAR_HEIGHT : 0),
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
