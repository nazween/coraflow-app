import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { MonthGrid, agendaDayTitle, formatDay, todayYmd, ymd, type MonthGridHandle } from '@/features/datetime';
import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GlassButton,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Segmented,
  Skeleton,
  Switch,
  Text,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { fetchScopePage } from '../api';
import { ActivityRow } from '../components/ActivityRow';
import { DayAgenda } from '../components/DayAgenda';
import { DragGhost, useDragGhost } from '../components/DragToDay';
import { MoveSheet } from '../components/MoveSheet';
import { activityRoute, isForbiddenError, newRoute, useGo, useGoBack, useMonth, usePendingCount, useToday } from '../hooks';
import { scopeKey } from '../keys';
import { activitiesOn, firstOfMonth, gridRange, inGrid, marksFor, monthOf, sortForDay } from '../month';
import { isSameSpot, moveToDay } from '../move';
import { requestMove, useBindActivityClient } from '../outbox';
import { ACTIVITY_TABS, isWaiting, type Activity, type ActivityScope, type ActivityTab, type MoveBody } from '../types';

const TAB_OPTIONS = [
  { value: 'calendar', label: 'Calendar' },
  { value: 'list', label: 'List' },
  { value: 'today', label: 'Today' },
] as const;

/** The tab a `?tab=` link names. Anything else is the calendar. */
export function tabOf(param: string | string[] | undefined): ActivityTab {
  const text = Array.isArray(param) ? param[0] : param;
  return (ACTIVITY_TABS as readonly string[]).includes(text ?? '') ? (text as ActivityTab) : 'calendar';
}

/** What an offline phone with nothing cached is told: the error card says "Check your connection and try again.". */
const OFFLINE: ErrorLike = { code: 'network' };

export interface ActivitiesScreenProps {
  /** The `?tab=` of the route: `list` or `today` open that tab; anything else, the calendar. */
  tab?: string | string[];
}

/**
 * `/m/activity`: the resort's activities in three tabs (ACT-01 to ACT-03). Everybody who may open the module sees them; only a
 * person with `activity.manage` gets the Add button, the drag and "Move to...".
 */
export function ActivitiesScreen({ tab }: ActivitiesScreenProps) {
  const canRead = useCan('activity.access');
  const goBack = useGoBack('/(tabs)/apps');
  if (!canRead) {
    return (
      <Screen
        testID="activity-screen"
        navBar={<NavBar title="Activities" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      >
        <ForbiddenState testID="activity-forbidden" />
      </Screen>
    );
  }
  return <Activities tabParam={tab} />;
}

function Activities({ tabParam }: { tabParam: string | string[] | undefined }) {
  const theme = useTheme();
  const { space, reduceMotion } = theme;
  const client = useBindActivityClient();
  const go = useGo();
  const goBack = useGoBack('/(tabs)/apps');
  const online = useIsOnline();
  const pending = usePendingCount();
  const canManage = useCan('activity.manage');

  const [tab, setTab] = useState<ActivityTab>(() => tabOf(tabParam));
  // A link that opens this screen again with another tab (the screen is already mounted) changes the tab.
  const lastParam = useRef(tabParam);
  useEffect(() => {
    if (lastParam.current === tabParam) return;
    lastParam.current = tabParam;
    setTab(tabOf(tabParam));
  }, [tabParam]);

  const today = todayYmd();
  const [month, setMonth] = useState(() => firstOfMonth(today) ?? today);
  const [selected, setSelected] = useState(today);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [scope, setScope] = useState<ActivityScope>('upcoming');
  const [moving, setMoving] = useState<Activity | null>(null);

  const grid = useRef<MonthGridHandle>(null);
  // The row that opened "Move to...": a screen reader's focus goes back to it when the sheet closes.
  const moveOpener = useRef<View | null>(null);
  const ghost = useDragGhost();

  const monthQuery = useMonth(month, tab === 'calendar');
  const todayQuery = useToday(tab === 'today');

  const range = useMemo(() => gridRange(month), [month]);
  const marks = useMemo(() => marksFor(monthQuery.data ?? [], range ?? undefined), [monthQuery.data, range]);
  const dayRows = useMemo(() => activitiesOn(monthQuery.data ?? [], selected), [monthQuery.data, selected]);

  const changeMonth = useCallback((next: string) => {
    setMonth(next);
    // The chosen day stays while the new grid still shows it; otherwise today (in this month) or the first of the month.
    setSelected((current) => {
      if (inGrid(next, current)) return current;
      return monthOf(todayYmd()) === monthOf(next) ? todayYmd() : (firstOfMonth(next) ?? current);
    });
  }, []);

  const jumpToToday = useCallback(() => {
    const now = todayYmd();
    setMonth(firstOfMonth(now) ?? now);
    setSelected(now);
  }, []);

  const startMove = useCallback(
    (activity: Activity, body: MoveBody | null, label: string) => {
      if (!body || isSameSpot(activity, body.start)) return;
      // Follow the activity: its new day is chosen, and the grid goes to that month when it is not on show.
      const day = ymd(body.start);
      setSelected(day);
      setMonth((current) => (inGrid(current, day) ? current : (firstOfMonth(day) ?? current)));
      // The success toast waits for the entry: when the phone could not save it, requestMove has put the activity back and
      // said so, and a "Moved" beside that would contradict it.
      void requestMove({ client, activity, body }).then((entry) => {
        if (entry !== null) toast({ message: `Moved to ${label}`, tone: 'success' });
      });
    },
    [client],
  );

  const onDrop = useCallback(
    (activity: Activity, day: string) => startMove(activity, moveToDay(activity, day), formatDay(day)),
    [startMove],
  );

  const onSheetMove = useCallback(
    (activity: Activity, body: MoveBody) => startMove(activity, body, formatDay(body.start)),
    [startMove],
  );

  const open = useCallback((activity: Activity) => go(activityRoute(activity.id)), [go]);
  const openSheet = useCallback((activity: Activity, row: View | null = null) => {
    moveOpener.current = row;
    setMoving(activity);
  }, []);

  const addDay = tab === 'calendar' ? selected : tab === 'today' ? today : undefined;
  const navBar = (
    <NavBar
      title="Activities"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
      trailing={
        canManage ? (
          <GlassButton
            testID="activity-add"
            icon="plus"
            accessibilityLabel="Add"
            accessibilityHint={addDay ? `Plans an activity on ${formatDay(addDay)}` : 'Plans a new activity'}
            onPress={() => go(newRoute(addDay))}
          />
        ) : undefined
      }
    />
  );

  const switcher = (
    <Segmented
      testID="activity-tabs"
      accessibilityLabel="Show activities as"
      options={TAB_OPTIONS}
      value={tab}
      onChange={(next) => setTab(next as ActivityTab)}
    />
  );
  const banner = !online ? <OfflineBanner testID="activity-offline" status="offline" pendingCount={pending} /> : null;
  // Without the drag (Reduce Motion) a long press on a row opens "Move to...".
  const longPressMoves = canManage && reduceMotion;

  let body: React.ReactNode;
  if (tab === 'list') {
    body = (
      <CursorList<Activity>
        testID="activity-list"
        queryKey={scopeKey(scope)}
        fetchPage={(cursor, signal) => fetchScopePage(scope, cursor, signal)}
        keyExtractor={(activity) => String(activity.id)}
        skeletonLeading="square"
        errorTitle="Couldn't load activities"
        empty={
          scope === 'upcoming'
            ? { title: 'Nothing is coming up', message: 'Activities that are planned will appear here.', icon: 'sparkle' }
            : { title: 'No past activities', message: 'Activities that are over will appear here.', icon: 'sparkle' }
        }
        header={
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            {switcher}
            {banner}
            <Card>
              <Row
                testID="activity-past-row"
                title="Past activities"
                subtitle={scope === 'past' ? 'Showing what is over, latest first' : 'Showing what is coming up'}
                icon="calcheck"
                chevron={false}
                trailing={
                  <Switch
                    testID="activity-past-switch"
                    accessibilityLabel="Past activities"
                    value={scope === 'past'}
                    onChange={(on) => setScope(on ? 'past' : 'upcoming')}
                  />
                }
              />
            </Card>
          </View>
        }
        renderItem={({ item }) => (
          <Card style={{ marginBottom: space.sm }}>
            <ActivityRow
              testID={`activity-row-${item.id}`}
              activity={item}
              showDay
              onPress={() => open(item)}
              onMove={canManage && !isWaiting(item) ? (row) => openSheet(item, row) : undefined}
              longPressMoves={canManage}
            />
          </Card>
        )}
      />
    );
  } else if (tab === 'today') {
    const rows = sortForDay(todayQuery.data ?? []);
    let content: React.ReactNode;
    if (todayQuery.isError && todayQuery.data === undefined) {
      content = isForbiddenError(todayQuery.error) ? (
        <ForbiddenState testID="activity-forbidden" />
      ) : (
        <ErrorState
          testID="activity-today-error"
          title="Couldn't load today"
          error={todayQuery.error as ErrorLike}
          onRetry={() => void todayQuery.refetch()}
          retrying={todayQuery.isRefetching}
        />
      );
    } else if (todayQuery.data === undefined && todayQuery.fetchStatus === 'paused') {
      content = (
        <ErrorState testID="activity-today-error" title="Couldn't load today" error={OFFLINE} onRetry={() => void todayQuery.refetch()} />
      );
    } else if (todayQuery.data === undefined) {
      content = (
        <View testID="activity-today-loading" style={{ gap: space.sm }}>
          <Skeleton height={64} />
          <Skeleton height={64} />
          <Skeleton height={64} />
        </View>
      );
    } else if (rows.length === 0) {
      content = <EmptyState testID="activity-today-empty" title="Nothing is planned for today." icon="sparkle" tone="sand" />;
    } else {
      content = (
        <Card testID="activity-today-list" separatorInset={64}>
          {rows.map((activity) => (
            <ActivityRow
              key={activity.id}
              testID={`activity-row-${activity.id}`}
              activity={activity}
              onPress={() => open(activity)}
              onMove={canManage && !isWaiting(activity) ? (row) => openSheet(activity, row) : undefined}
              longPressMoves={canManage}
            />
          ))}
        </Card>
      );
    }
    body = (
      <View style={{ paddingHorizontal: space.gutter, gap: space.md }}>
        {switcher}
        {banner}
        <Text role="callout" tone="tealInk" accessibilityRole="header" testID="activity-today-heading">
          {agendaDayTitle(today, today)}
        </Text>
        {content}
      </View>
    );
  } else {
    const failed = monthQuery.isError && monthQuery.data === undefined;
    const forbidden = failed && isForbiddenError(monthQuery.error);
    const offlineEmpty = monthQuery.data === undefined && monthQuery.fetchStatus === 'paused';
    body = (
      <View style={{ gap: space.md }}>
        <View style={{ paddingHorizontal: space.gutter, gap: space.md }}>
          {switcher}
          {banner}
        </View>
        <View style={{ paddingHorizontal: space.gutter }}>
          <View style={{ alignItems: 'flex-end' }}>
            <Button testID="activity-today-jump" label="Today" icon="cal" size="sm" variant="tinted" onPress={jumpToToday} />
          </View>
          <MonthGrid
            ref={grid}
            month={month}
            onMonthChange={changeMonth}
            selected={selected}
            onSelect={setSelected}
            marks={marks}
            highlightDay={highlight}
          />
        </View>
        {forbidden ? (
          <View style={{ paddingHorizontal: space.gutter }}>
            <ForbiddenState testID="activity-forbidden" />
          </View>
        ) : (
          <DayAgenda
            day={selected}
            activities={dayRows}
            loading={monthQuery.data === undefined && !failed && !offlineEmpty}
            error={failed ? (monthQuery.error as ErrorLike) : offlineEmpty ? OFFLINE : null}
            onRetry={() => void monthQuery.refetch()}
            retrying={monthQuery.isRefetching}
            canMove={canManage}
            longPressMoves={longPressMoves}
            grid={grid}
            ghost={ghost}
            onHover={setHighlight}
            onDrop={onDrop}
            onOpen={open}
            onMove={openSheet}
          />
        )}
      </View>
    );
  }

  const refresh = tab === 'calendar' ? () => monthQuery.refetch() : tab === 'today' ? () => todayQuery.refetch() : undefined;

  return (
    <View style={{ flex: 1 }}>
      <Screen
        testID="activity-screen"
        scroll={tab === 'list' ? 'list' : true}
        onRefresh={refresh}
        navBar={navBar}
        contentContainerStyle={{ paddingBottom: space.xxl }}
      >
        {body}
      </Screen>
      <DragGhost controller={ghost} />
      <MoveSheet activity={moving} onClose={() => setMoving(null)} onMove={onSheetMove} opener={moveOpener} />
    </View>
  );
}
