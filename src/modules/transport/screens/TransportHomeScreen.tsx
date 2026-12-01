import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { todayYmd } from '@/features/datetime';
import { MonthStepper, StatGrid, compareMonths, currentMonth, isMonthKey, monthBounds, shiftMonth, type StatItem } from '@/features/opskit';
import { useOutbox } from '@/lib/outbox';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  Skeleton,
  SkeletonRow,
  confirm,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { closeMonth, deleteRefuel, monthTitle, unlockMonth } from '../api';
import { FuelHero, FuelHeroSkeleton, type TankState } from '../components/FuelHero';
import { RefuelSheet, type RefuelFix } from '../components/RefuelSheet';
import {
  QueuedRefuelRow,
  QueuedTripRow,
  RefusedRow,
  ServerRefuelRow,
  ServerTripRow,
  refuelLine,
  refuelTitle,
  tripFacts,
  tripLine,
} from '../components/Rows';
import { dollars, litres, numberText } from '../format';
import {
  NEW_TRIP_ROUTE,
  REPORT_ROUTE,
  SETTINGS_ROUTE,
  failureSentence,
  isForbiddenError,
  monthOf,
  tripRoute,
  useGo,
  useGoBack,
  useTransportMonth,
  useTransportSettings,
} from '../hooks';
import { MONTH_ROOT, afterWriteKeys } from '../keys';
import { dismissRefused, useBindTransportClient, useQueuedRows, type QueuedRefuel, type QueuedTrip } from '../outbox';
import type { Refuel, TransportMonth, Trip } from '../schemas';

export interface TransportHomeScreenProps {
  /** The `?month=YYYY-MM` of a link: the month to open on. The running month when it is missing or is not a month. */
  month?: string | string[] | undefined;
}

const OFFLINE: ErrorLike = { code: 'network' };

/** Newest first, as the website's page lists a month. */
function newestFirst(a: { date: string; departure?: string }, b: { date: string; departure?: string }): number {
  return b.date.localeCompare(a.date) || (b.departure ?? '').localeCompare(a.departure ?? '');
}

type TripItem = { kind: 'trip'; trip: Trip } | { kind: 'waiting'; row: QueuedTrip };
type RefuelItem = { kind: 'refuel'; refuel: Refuel } | { kind: 'waiting'; row: QueuedRefuel };

const itemDate = (item: TripItem | RefuelItem) => (item.kind === 'trip' ? item.trip.date : item.kind === 'refuel' ? item.refuel.date : item.row.body.date);

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 26,
  },
  statCells: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
});

/**
 * `/m/transport` (TRN-01, TRN-05, TRN-06, TRN-07, TRN-08, TRN-09): one month of the speed boat log. A month stepper over the months
 * on offer; the fuel in the tank against the tank and its reserve; the totals; the trips and the refuels, newest first, with what
 * is still waiting on the phone laid over them; and, at the end, the two month actions.
 *
 * A new trip and a refuel are logged at the jetty where the signal drops, so they are saved on the phone and sent by the outbox.
 * Deleting a refuel, closing a month and unlocking one need the server: they are online only, behind a confirm. A locked month is
 * read only.
 */
export function TransportHomeScreen({ month: monthParam }: TransportHomeScreenProps) {
  const { space } = useTheme();
  const inset = useMemo(() => ({ marginHorizontal: space.gutter }), [space.gutter]);
  const go = useGo();
  // Opened by a link with nothing under it, the log goes back to the Home tab.
  const goBack = useGoBack('/(tabs)/home');
  const client = useBindTransportClient();
  const online = useIsOnline();
  const canUse = useCan('transport.access');
  const running = useMemo(() => currentMonth(), []);
  const [opened] = useState<string>(() => monthOf(monthParam) ?? running);
  const [chosen, setChosen] = useState<string>(opened);

  const monthQuery = useTransportMonth(chosen, canUse);
  const settingsQuery = useTransportSettings(canUse);
  const queued = useQueuedRows(chosen);
  const outbox = useOutbox();
  const data = monthQuery.data;
  const locked = data?.locked === true;

  const [refuelOpen, setRefuelOpen] = useState(false);
  const [fix, setFix] = useState<RefuelFix | null>(null);
  const [busy, setBusy] = useState<'close' | 'unlock' | null>(null);
  // Set before anything is awaited, so a second tap while the question is still open starts nothing.
  const working = useRef(false);
  const refuelOpener = useRef<View>(null);

  // The months on offer: those of the month on screen, or of a month the phone has already read (while another one loads). The
  // server lists the months that have a row plus the month asked for, so an earlier month's answer leaves out a running month that
  // has no row yet (before its first trip, refuel or close). The running month and the month the screen was opened on are always
  // added, so the person can always step back to them.
  const knownMonths = useMemo<string[]>(() => {
    const always = [running, opened, chosen];
    if (data) return [...new Set([...data.available_months, ...always])].sort();
    const read = client
      .getQueriesData<{ data: TransportMonth }>({ queryKey: MONTH_ROOT })
      .map(([, page]) => page?.data.available_months ?? [])
      .filter((list) => list.length > 0);
    return [...new Set([...read.flat(), ...always])].sort();
  }, [client, data, chosen, running, opened]);

  const waitingTrips = useMemo(() => queued.trips.filter((row) => row.waiting), [queued.trips]);
  const refusedTrips = useMemo(() => queued.trips.filter((row) => row.refused), [queued.trips]);
  const waitingRefuels = useMemo(() => queued.refuels.filter((row) => row.waiting), [queued.refuels]);
  const refusedRefuels = useMemo(() => queued.refuels.filter((row) => row.refused), [queued.refuels]);

  const tripItems = useMemo<TripItem[]>(() => {
    return [
      ...(data?.trips ?? []).map((trip): TripItem => ({ kind: 'trip', trip })),
      ...waitingTrips.map((row): TripItem => ({ kind: 'waiting', row })),
    ].sort((a, b) => newestFirst({ date: itemDate(a), departure: a.kind === 'trip' ? a.trip.departure : a.row.body.departure }, { date: itemDate(b), departure: b.kind === 'trip' ? b.trip.departure : b.row.body.departure }));
  }, [data, waitingTrips]);

  const refuelItems = useMemo<RefuelItem[]>(() => {
    return [...(data?.refuels ?? []).map((refuel): RefuelItem => ({ kind: 'refuel', refuel })), ...waitingRefuels.map((row): RefuelItem => ({ kind: 'waiting', row }))].sort((a, b) =>
      itemDate(b).localeCompare(itemDate(a)),
    );
  }, [data, waitingRefuels]);

  const say = (error: unknown): void => {
    void haptic('error');
    toast({ message: failureSentence(error), tone: 'danger' });
  };

  // -------------------------------------------------------------------------------------------------------
  // Where the home leads
  // -------------------------------------------------------------------------------------------------------

  const openSettings = () => go(SETTINGS_ROUTE);
  const openReport = () => go(`${REPORT_ROUTE}?month=${chosen}`);
  const openTrip = (trip: Trip) => go(tripRoute(trip.id, chosen));
  const openNewTrip = () => {
    // A trip is logged for today. In another month the person picks the day, starting on the first.
    const day = chosen === running ? todayYmd() : isMonthKey(chosen) ? monthBounds(chosen).start : todayYmd();
    go(`${NEW_TRIP_ROUTE}?date=${day}&month=${chosen}`);
  };
  const fixTrip = (row: QueuedTrip) => go(`${NEW_TRIP_ROUTE}?from=${row.entry.id}&date=${row.body.date}&month=${chosen}`);
  const fixRefuel = (row: QueuedRefuel) => {
    setFix({ entryId: row.entry.id, values: { date: row.body.date, requested_amount: String(row.body.requested_amount), actual_amount: String(row.body.actual_amount), remarks: row.body.remarks ?? '' } });
    setRefuelOpen(true);
  };
  const openRefuel = () => {
    setFix(null);
    setRefuelOpen(true);
  };
  const closeRefuel = () => {
    setRefuelOpen(false);
    setFix(null);
  };

  // -------------------------------------------------------------------------------------------------------
  // The month actions and deleting a refuel: online only, behind a confirm
  // -------------------------------------------------------------------------------------------------------

  const askClose = (): void => {
    if (!requireOnline(() => undefined, { toast }) || working.current) return;
    const fuel = data?.current_fuel ?? 0;
    const next = shiftMonth(chosen, 1);
    void (async () => {
      const yes = await confirm({
        title: `Close ${monthTitle(chosen)}?`,
        message: `The month closes with ${litres(fuel)}. That fuel opens ${monthTitle(next)}. Closing does not lock the month.`,
        confirmLabel: 'Close month',
      });
      if (!yes || working.current) return;
      working.current = true;
      setBusy('close');
      try {
        const answer = await closeMonth(chosen);
        void haptic('success');
        toast({ message: `${monthTitle(chosen)} closed. ${litres(answer.data.closing_fuel)} carries over to ${monthTitle(answer.data.next_month)}.`, tone: 'success' });
        void invalidateForNotice(client, afterWriteKeys());
      } catch (error) {
        say(error);
      } finally {
        working.current = false;
        setBusy(null);
      }
    })();
  };

  const askUnlock = (): void => {
    if (!requireOnline(() => undefined, { toast }) || working.current) return;
    void (async () => {
      const yes = await confirm({ title: `Unlock ${monthTitle(chosen)}?`, message: 'Trips and refuels can be added and changed again.', confirmLabel: 'Unlock' });
      if (!yes || working.current) return;
      working.current = true;
      setBusy('unlock');
      try {
        await unlockMonth(chosen);
        void haptic('success');
        toast({ message: `${monthTitle(chosen)} is unlocked.`, tone: 'success' });
        void invalidateForNotice(client, afterWriteKeys());
      } catch (error) {
        say(error);
      } finally {
        working.current = false;
        setBusy(null);
      }
    })();
  };

  const askDeleteRefuel = (refuel: Refuel): void => {
    if (!requireOnline(() => undefined, { toast }) || working.current) return;
    void (async () => {
      const yes = await confirm({ title: 'Delete this refuel?', message: 'The litres come off the tank again. This cannot be undone.', confirmLabel: 'Delete', destructive: true });
      if (!yes || working.current) return;
      working.current = true;
      try {
        await deleteRefuel(refuel.id);
        void haptic('success');
        toast({ message: 'Refuel deleted', tone: 'success' });
        void invalidateForNotice(client, afterWriteKeys());
      } catch (error) {
        say(error);
      } finally {
        working.current = false;
      }
    })();
  };

  const throwTrip = (row: QueuedTrip) => void dismissRefused(row.entry.id, 'trip');
  const throwRefuel = (row: QueuedRefuel) => void dismissRefused(row.entry.id, 'refuel');

  // -------------------------------------------------------------------------------------------------------
  // The screen
  // -------------------------------------------------------------------------------------------------------

  const refresh = () => (canUse ? Promise.all([monthQuery.refetch(), settingsQuery.refetch()]) : undefined);

  const nav = (
    <NavBar
      testID="transport-nav"
      title="Transport"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
      trailing={[
        { icon: 'chart', label: 'Report and export', onPress: openReport, disabled: !canUse, testID: 'transport-nav-report' },
        { icon: 'gear', label: 'Settings', onPress: openSettings, disabled: !canUse, testID: 'transport-nav-settings' },
      ]}
    />
  );

  const stats: StatItem[] = data
    ? [
        { label: 'Trips', value: data.totals.trips },
        { label: 'Fuel used', value: data.totals.fuel, unit: 'L', format: numberText },
        { label: 'Cost', value: data.totals.cost, format: dollars },
        { label: 'Guests', value: data.totals.guests },
        { label: 'Staff', value: data.totals.staff },
        { label: 'Refuelled', value: data.totals.refueled, unit: 'L', format: numberText },
      ]
    : [];

  const tankState: TankState = settingsQuery.data !== undefined ? 'ready' : settingsQuery.isError ? 'failed' : 'loading';
  const bounds = isMonthKey(chosen) ? monthBounds(chosen) : null;
  // The day the refuel sheet starts on. A refuel belongs to the month on screen, so the day is inside it: today when today is in
  // that month, the last day of a month gone by, or the first day of one to come. The server files a refuel under the month of its
  // date, so one dated in another month would not be listed in the month the sheet names.
  const today = todayYmd();
  const refuelDay = bounds && today.slice(0, 7) !== chosen ? (compareMonths(chosen, today.slice(0, 7)) < 0 ? bounds.end : bounds.start) : today;

  const tripCount = (data?.trips.length ?? 0) + waitingTrips.length;
  const refuelCount = (data?.refuels.length ?? 0) + waitingRefuels.length;

  const actions = (
    <View style={[styles.actions, inset]}>
      <Button testID="transport-refuel" ref={refuelOpener} label="Refuel" icon="plus" variant="secondary" block onPress={openRefuel} />
      <Button testID="transport-new-trip" label="New trip" icon="plus" block onPress={openNewTrip} />
    </View>
  );

  /**
   * The trips and the refuels of the month, with what the outbox holds for it laid over them. `known` is false when nothing of the
   * month is on the phone (offline, never read): only what is waiting or was refused is listed then, with no empty state, since
   * nobody knows what the server holds.
   */
  const lists = (known: boolean) => (
    <>
      <Group>
        <Section title="Trips" aside={known ? `${tripCount} this month` : `${waitingTrips.length} waiting`}>
          {refusedTrips.map((row) => (
            <RefusedRow
              key={row.entry.id}
              what="trip"
              entryId={row.entry.id}
              title={row.body.route || 'No route'}
              facts={`${tripLine(row.body)} · ${tripFacts({ fuel_liters: row.body.fuel_liters ?? 0, guests: row.body.guests ?? 0, staff: row.body.staff ?? 0, department: row.body.department ?? '' })}`}
              onFix={() => fixTrip(row)}
              onThrow={() => throwTrip(row)}
              testID={`transport-trip-refused-${row.entry.id}`}
            />
          ))}
          {tripItems.length > 0 ? (
            <Card testID="transport-trips">
              {tripItems.map((item) =>
                item.kind === 'trip' ? (
                  <ServerTripRow key={`trip-${item.trip.id}`} trip={item.trip} onOpen={openTrip} />
                ) : (
                  <QueuedTripRow key={`waiting-${item.row.entry.id}`} row={item.row} />
                ),
              )}
            </Card>
          ) : known && refusedTrips.length === 0 ? (
            <EmptyState
              testID="transport-trips-empty"
              icon="boat"
              tone="sand"
              title="No trips recorded"
              message={locked ? 'This month is locked, so none can be added.' : 'Tap New trip to log the first one.'}
            />
          ) : null}
        </Section>
      </Group>

      <Group>
        <Section title="Refuels" aside={known ? `${refuelCount} this month` : `${waitingRefuels.length} waiting`}>
          {refusedRefuels.map((row) => (
            <RefusedRow
              key={row.entry.id}
              what="refuel"
              entryId={row.entry.id}
              title={refuelTitle({ actual_amount: row.body.actual_amount })}
              facts={refuelLine({ date: row.body.date, requested_amount: row.body.requested_amount, remarks: row.body.remarks ?? '' })}
              onFix={() => fixRefuel(row)}
              onThrow={() => throwRefuel(row)}
              testID={`transport-refuel-refused-${row.entry.id}`}
            />
          ))}
          {refuelItems.length > 0 ? (
            <Card testID="transport-refuels">
              {refuelItems.map((item) =>
                item.kind === 'refuel' ? (
                  <ServerRefuelRow key={`refuel-${item.refuel.id}`} refuel={item.refuel} onDelete={locked ? undefined : askDeleteRefuel} online={online} />
                ) : (
                  <QueuedRefuelRow key={`waiting-${item.row.entry.id}`} row={item.row} />
                ),
              )}
            </Card>
          ) : known && refusedRefuels.length === 0 ? (
            <EmptyState
              testID="transport-refuels-empty"
              icon="bottle"
              tone="sand"
              title="No refuels recorded"
              message={locked ? 'This month is locked, so none can be added.' : 'Tap Refuel when the tank is filled.'}
            />
          ) : null}
        </Section>
      </Group>
    </>
  );

  let body: React.ReactNode;
  if (!canUse) {
    body = <ForbiddenState testID="transport-forbidden" />;
  } else if (data === undefined) {
    if (monthQuery.isError && isForbiddenError(monthQuery.error)) body = <ForbiddenState testID="transport-forbidden" />;
    else if (monthQuery.isError)
      body = <ErrorState testID="transport-error" title="Couldn't load the boat log" error={monthQuery.error as ErrorLike} onRetry={() => void monthQuery.refetch()} retrying={monthQuery.isRefetching} />;
    else if (!online || monthQuery.fetchStatus === 'paused') {
      // Nothing of this month is on the phone and there is no signal: at the jetty this is when a trip is logged, so a trip and a
      // refuel can still be queued, and what is already waiting is listed. Whether the month is locked is not known; the server's
      // answer comes back on the row when it is sent.
      body = (
        <>
          <ErrorState
            testID="transport-error"
            title="Couldn't load the boat log"
            error={OFFLINE}
            onRetry={() => void monthQuery.refetch()}
            style={[inset, { marginBottom: space.lg }]}
          />
          {actions}
          {lists(false)}
        </>
      );
    } else body = <HomeSkeleton />;
  } else {
    body = (
      <>
        {locked ? (
          <View style={inset}>
            <Banner
              testID="transport-locked"
              tone="warn"
              icon="lock"
              title="Month locked"
              message="This month is read only. Trips and refuels can't be added, changed or deleted."
              action={{ label: 'Unlock', onPress: askUnlock, loading: busy === 'unlock', disabled: !online }}
              style={{ marginBottom: space.md }}
            />
          </View>
        ) : null}

        {monthQuery.isError ? (
          <View style={inset}>
            <Banner
              testID="transport-stale"
              tone="warn"
              icon="alert"
              title="Couldn't refresh the log"
              message="This is the log as it was last loaded."
              action={{ label: 'Try again', onPress: () => void monthQuery.refetch(), loading: monthQuery.isRefetching }}
              style={{ marginBottom: space.md }}
            />
          </View>
        ) : null}

        <View style={inset}>
          <FuelHero month={data} settings={settingsQuery.data} tankState={tankState} onRetrySettings={() => void settingsQuery.refetch()} onSetTank={openSettings} />
          <StatGrid testID="transport-stats" items={stats} />
        </View>

        {!locked ? actions : <View style={{ height: space.lg }} />}

        {lists(true)}

        <Group footer="Closing a month records its fuel and carries it to the next month. It does not lock the month.">
          <Section title="Month" variant="small">
            <Card>
              <Row
                testID="transport-close-month"
                icon="check-circle"
                iconTone="teal"
                title={`Close ${monthTitle(chosen)}`}
                subtitle={`Carries ${litres(data.current_fuel)} to ${monthTitle(shiftMonth(chosen, 1))} as its opening fuel`}
                disabled={!online || busy !== null}
                onPress={askClose}
                accessibilityHint="Asks first, then closes the month"
              />
              {locked ? (
                <Row
                  testID="transport-unlock-month"
                  icon="lock"
                  iconTone="sand"
                  title={`Unlock ${monthTitle(chosen)}`}
                  subtitle="Lets trips and refuels be added and changed again"
                  disabled={!online || busy !== null}
                  onPress={askUnlock}
                  accessibilityHint="Asks first, then unlocks the month"
                />
              ) : null}
            </Card>
          </Section>
        </Group>
      </>
    );
  }

  return (
    <Screen
      testID="transport-home"
      navBar={nav}
      onRefresh={refresh}
      refreshing={monthQuery.isRefetching}
      contentContainerStyle={{ paddingTop: space.sm }}
    >
      {!online ? <OfflineBanner testID="transport-offline" status="offline" pendingCount={outbox.pending} /> : null}
      <MonthStepper
        testID="month-stepper"
        value={chosen}
        onChange={(month) => {
          setChosen(month);
          closeRefuel();
        }}
        months={canUse ? knownMonths : undefined}
        caption={locked ? 'Locked' : chosen === running ? 'This month' : undefined}
        style={[inset, { marginVertical: space.md }]}
      />
      {body}
      <RefuelSheet
        visible={refuelOpen}
        onClose={closeRefuel}
        month={chosen}
        today={refuelDay}
        minDate={bounds?.start}
        maxDate={bounds?.end}
        fix={fix}
        opener={refuelOpener}
      />
    </Screen>
  );
}

/** The month while it loads: the hero card, the six totals and three rows, each where the real one will be. */
function HomeSkeleton() {
  const { space } = useTheme();
  return (
    <View testID="transport-home-skeleton" style={{ marginHorizontal: space.gutter }} accessible accessibilityLabel="Loading the boat log">
      <FuelHeroSkeleton />
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.statCells}>
          <Skeleton height={88} radius={18} style={{ flex: 1 }} />
          <Skeleton height={88} radius={18} style={{ flex: 1 }} />
        </View>
      ))}
      <SkeletonRow testID="transport-home-skeleton-rows" count={3} leading="square" card style={{ marginTop: space.xxl }} />
    </View>
  );
}
