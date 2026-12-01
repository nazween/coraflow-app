import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { AgendaList, MonthGrid, formatDay, todayYmd } from '@/features/datetime';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  Card,
  ErrorState,
  ForbiddenState,
  GlassButton,
  NavBar,
  OfflineBanner,
  Screen,
  Skeleton,
  confirm,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { EntryRow } from '../components/EntryRow';
import { EntrySheet } from '../components/EntrySheet';
import { editRoute, isForbiddenError, newRoute, useGo, useGoBack, useMonth, usePendingCount } from '../hooks';
import { entriesOn, firstOfMonth, gridRange, inGrid, marksFor, monthOf } from '../month';
import { requestDelete, useBindCalendarClient } from '../outbox';
import type { CalendarEntry } from '../types';

/** Where "back" goes when nothing is under the screen (a link or a push opened it): the Apps tab. */
const APPS_HOME = '/(tabs)/apps';

/** What an offline phone with nothing cached for the month is told: the error card says "Check your connection and try again.". */
const OFFLINE: ErrorLike = { code: 'network' };

const EMPTY_DAY = 'Nothing is planned on this day.';

/**
 * `/m/calendar`: the portal calendar of resort dates (CAL-01, CAL-02). A month grid with a coloured dot for each entry of a day
 * (up to three), and under it the chosen day's entries in an agenda: a colour bar, the title, the time and the place. An entry
 * that runs over several days marks every day it covers. Tapping an entry opens its sheet. Everybody who may open the module
 * reads; only a person with `calendar.manage` gets the Add button and, in the sheet, Edit and Delete.
 *
 * Each month is read once, as the 42 days its grid shows, and kept: months already seen stay readable with no connection, and
 * a month that was never read says so instead of showing nothing.
 */
export function CalendarScreen() {
  const canRead = useCan('calendar.access');
  const goBack = useGoBack(APPS_HOME);
  if (!canRead) {
    return (
      <Screen
        testID="calendar-screen"
        navBar={<NavBar title="Calendar" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      >
        <ForbiddenState testID="calendar-forbidden" />
      </Screen>
    );
  }
  return <Calendar />;
}

function Calendar() {
  const { space } = useTheme();
  const client = useBindCalendarClient();
  const go = useGo();
  const goBack = useGoBack(APPS_HOME);
  const online = useIsOnline();
  const pending = usePendingCount();
  const canManage = useCan('calendar.manage');

  const today = todayYmd();
  const [month, setMonth] = useState(() => firstOfMonth(today) ?? today);
  const [selected, setSelected] = useState(today);
  const [openId, setOpenId] = useState<number | null>(null);
  // The row that opened the sheet: screen reader focus goes back to it when the sheet closes.
  const opener = useRef<View | null>(null);

  const monthQuery = useMonth(month);
  const range = useMemo(() => gridRange(month), [month]);
  const marks = useMemo(() => marksFor(monthQuery.data ?? [], range ?? undefined), [monthQuery.data, range]);
  const dayRows = useMemo(() => entriesOn(monthQuery.data ?? [], selected), [monthQuery.data, selected]);
  // The sheet shows the entry as the month holds it now: an edit made elsewhere shows at once, and a deleted entry closes it.
  const open = useMemo<CalendarEntry | null>(
    () => (openId === null ? null : ((monthQuery.data ?? []).find((entry) => entry.id === openId) ?? null)),
    [monthQuery.data, openId],
  );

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

  const edit = useCallback(
    (entry: CalendarEntry) => {
      setOpenId(null);
      go(editRoute(entry.id));
    },
    [go],
  );

  const remove = useCallback(
    async (entry: CalendarEntry) => {
      const yes = await confirm({
        title: 'Delete this entry?',
        message: 'It is taken off the calendar for everyone. This cannot be undone.',
        confirmLabel: 'Delete entry',
        destructive: true,
      });
      if (!yes) return;
      // The sheet closes with the entry: if the server refuses, the entry comes back to the day list but the sheet stays shut.
      setOpenId(null);
      // When the phone could not save the delete, the helper has put the entry back and said so: no success toast then.
      const entryId = await requestDelete({ client, entry });
      if (entryId === null) return;
      toast({ message: 'Entry deleted', tone: 'success' });
    },
    [client],
  );

  const failed = monthQuery.isError && monthQuery.data === undefined;
  const offlineEmpty = monthQuery.data === undefined && monthQuery.fetchStatus === 'paused';
  const loading = monthQuery.data === undefined && !failed && !offlineEmpty;
  const error: ErrorLike | null = failed ? (monthQuery.error as ErrorLike) : offlineEmpty ? OFFLINE : null;

  const getDay = useCallback(() => selected, [selected]);
  const days = useMemo(() => [selected], [selected]);
  const keyOf = useCallback((entry: CalendarEntry) => String(entry.id), []);
  const renderItem = useCallback(
    (entry: CalendarEntry) => (
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: space.sm }}>
        <Card>
          <EntryRow
            testID={`calendar-row-${entry.id}`}
            entry={entry}
            day={selected}
            onPress={(row) => {
              opener.current = row.current;
              setOpenId(entry.id);
            }}
          />
        </Card>
      </View>
    ),
    [space.gutter, space.sm, selected],
  );

  const navBar = (
    <NavBar
      title="Calendar"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
      trailing={
        canManage ? (
          <GlassButton
            testID="calendar-add"
            icon="plus"
            accessibilityLabel="Add"
            accessibilityHint={`Adds an entry on ${formatDay(selected)}`}
            onPress={() => go(newRoute(selected))}
          />
        ) : undefined
      }
    />
  );

  let agenda: React.ReactNode;
  if (loading) {
    agenda = (
      <View testID="calendar-day-loading" style={{ paddingHorizontal: space.gutter, gap: space.sm, paddingTop: space.md }}>
        <Skeleton width={140} height={20} />
        <Skeleton height={64} />
        <Skeleton height={64} />
      </View>
    );
  } else if (error) {
    agenda = isForbiddenError(error) ? (
      <ForbiddenState testID="calendar-forbidden" />
    ) : (
      <View style={{ paddingHorizontal: space.gutter }}>
        <ErrorState
          testID="calendar-day-error"
          title="Couldn't load this month"
          error={error}
          onRetry={() => void monthQuery.refetch()}
          retrying={monthQuery.isRefetching}
        />
      </View>
    );
  } else {
    agenda = (
      <View testID="calendar-day-agenda">
        <AgendaList<CalendarEntry>
          testID="calendar-agenda"
          items={dayRows}
          getDay={getDay}
          days={days}
          keyExtractor={keyOf}
          renderItem={renderItem}
          emptyMessage={EMPTY_DAY}
          scrollEnabled={false}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen testID="calendar-screen" onRefresh={() => monthQuery.refetch()} navBar={navBar} contentContainerStyle={{ paddingBottom: space.xxl }}>
        <View style={{ gap: space.md }}>
          {!online ? (
            <View style={{ paddingHorizontal: space.gutter }}>
              <OfflineBanner testID="calendar-offline" status="offline" pendingCount={pending} />
            </View>
          ) : null}
          <View style={{ paddingHorizontal: space.gutter }}>
            <View style={{ alignItems: 'flex-end' }}>
              <Button testID="calendar-today-jump" label="Today" icon="cal" size="sm" variant="tinted" onPress={jumpToToday} />
            </View>
            <MonthGrid month={month} onMonthChange={changeMonth} selected={selected} onSelect={setSelected} marks={marks} />
          </View>
          {agenda}
        </View>
      </Screen>
      <EntrySheet
        entry={open}
        onClose={() => setOpenId(null)}
        canManage={canManage}
        onEdit={edit}
        onDelete={(entry) => void remove(entry)}
        opener={opener}
      />
    </View>
  );
}
