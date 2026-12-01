import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { todayYmd } from '@/features/datetime';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  OfflineBanner,
  Pill,
  PressableScale,
  Screen,
  NavBar,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import type { DayLogRow } from '../../schemas';
import { DayStepper } from '../components/DayStepper';
import { OutletPicker } from '../components/OutletPicker';
import { StateFrame } from '../components/StateFrame';
import { clampToToday, clock } from '../dates';
import { isForbiddenError, recordRoute, useDayLog, useFsmsBootstrap, useGoBack, useOpen, useOutletChoice } from '../hooks';
import { flagLook } from '../status';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The day log shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and this day log isn't saved on this phone yet. It shows when you are back online.";

export interface DayLogScreenProps {
  /** An outlet the route names (it must be one the server lists). */
  outlet?: number | null;
  /** The day the route names, `Y-m-d`. Default today. */
  date?: string | null;
}

interface RowProps {
  row: DayLogRow;
  onOpen: (row: DayLogRow) => void;
}

/** One line of the day log: when it was received, what it is, its reading with the flag in words, who entered it. */
function LogRow({ row, onOpen }: RowProps) {
  const { space } = useTheme();
  const look = flagLook(row.flag);
  const testID = `fsms-log-${row.id}`;
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[`${row.entered_at} ${row.title}.`, `${look.label}.`, row.is_late ? 'Entered late.' : '', row.summary ? `${row.summary}.` : '', row.corrective_action ? `Corrective action: ${row.corrective_action}.` : '', `Entered by ${row.by}.`].filter(Boolean).join(' ')}
      accessibilityHint="Opens the record"
      onPress={() => onOpen(row)}
      scaleTo={0.99}
      style={{ gap: space.sm, padding: space.lg, minHeight: 56 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md }}>
        <Text role="callout" tone="lagoon" style={{ flex: 1 }}>
          {row.title}
        </Text>
        <Text role="subhead" tone="muted" tabular>
          {row.entered_at}
        </Text>
      </View>
      <Text role="caption" tone="muted">
        {[row.subtitle, row.ref].filter(Boolean).join(' · ')}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Pill label={look.label} icon={look.icon} tone={look.tone} />
        {row.is_late ? <Pill label="Entered late" icon="clock" tone="coral" /> : null}
      </View>
      {row.summary ? (
        <Text role="callout" tone="text" tabular>
          {row.summary}
        </Text>
      ) : null}
      {row.corrective_action ? <Banner tone="warn" icon="alert" title="Corrective action" message={row.corrective_action} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text role="subhead" tone="muted" style={{ flex: 1 }}>
          {[row.by, row.check_time ? `done at ${clock(row.check_time)}` : null, row.edited ? 'changed' : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </PressableScale>
  );
}

/**
 * The day log (FSMS-10): every line recorded at an outlet on a day, newest first, with who entered it, the time they gave and when
 * it was received. A line opens its record. The outlet and the day can be changed here too.
 */
export function DayLogScreen({ outlet = null, date: routeDate = null }: DayLogScreenProps) {
  const { space } = useTheme();
  const goBack = useGoBack();
  const open = useOpen();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const access = useCan('fsms.access');
  const bootstrap = useFsmsBootstrap();
  const fsms = bootstrap.data?.data ?? null;
  const outlets = useMemo(() => fsms?.outlets ?? [], [fsms]);
  const { outletId, choose } = useOutletChoice(outlets, outlet);
  const today = todayYmd();
  const [chosenDay, setChosenDay] = useState<string | null>(routeDate);
  const date = clampToToday(chosenDay ?? today, today);
  const log = useDayLog(outletId, date);
  const rows = log.data?.data.rows ?? null;

  if (!access) {
    return (
      <StateFrame title="Records of the day" onBack={goBack} testID="fsms-log-forbidden-screen">
        <ForbiddenState testID="fsms-log-forbidden" />
      </StateFrame>
    );
  }

  let body: React.ReactNode;
  if (bootstrap.isError && isForbiddenError(bootstrap.error)) {
    // The person's food safety access was taken away: what is cached must not be shown as if it were live.
    body = <ForbiddenState testID="fsms-log-forbidden" />;
  } else if (bootstrap.isError && fsms === null) {
    // Without the bootstrap there is no outlet, so the day log cannot be asked for: the bootstrap is what to try again.
    body = (
      <ErrorState
        testID="fsms-log-bootstrap-error"
        error={bootstrap.error as ErrorLike}
        title="Couldn't load food safety"
        onRetry={() => void bootstrap.refetch()}
        retrying={bootstrap.isRefetching}
      />
    );
  } else if (rows === null) {
    if (log.isError && isForbiddenError(log.error)) {
      body = <ForbiddenState testID="fsms-log-forbidden" />;
    } else if (log.isError) {
      body = (
        <ErrorState
          testID="fsms-log-error"
          error={log.error as ErrorLike}
          title="Couldn't load the day log"
          onRetry={() => void log.refetch()}
          retrying={log.isRefetching}
        />
      );
    } else if (!online || log.fetchStatus === 'paused') {
      body = (
        <EmptyState testID="fsms-log-offline" icon="cloud-off" tone="fill" title="No connection" message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE} />
      );
    } else if (outletId === null && fsms !== null) {
      body = <EmptyState testID="fsms-log-no-outlet" icon="building" tone="fill" title="No outlet yet" message="An FSMS admin needs to add an outlet in Settings." />;
    } else {
      body = <SkeletonRow testID="fsms-log-skeleton" count={4} leading="square" card />;
    }
  } else if (rows.length === 0) {
    body = <EmptyState testID="fsms-log-empty" icon="clip" tone="fill" title="Nothing recorded on this day" message="Lines show here as they are entered." />;
  } else {
    body = (
      <Card testID="fsms-log-rows">
        {rows.map((row) => (
          <LogRow key={row.id} row={row} onOpen={(item) => open(recordRoute(item.record_id))} />
        ))}
      </Card>
    );
  }

  return (
    <Screen
      testID="fsms-log-screen"
      // The day log is asked for only once there is an outlet: before that a refetch would send none.
      onRefresh={() => Promise.all([bootstrap.refetch(), outletId !== null ? log.refetch() : Promise.resolve()])}
      navBar={<NavBar testID="fsms-log-nav" title="Records of the day" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <Group>
        <View style={{ gap: space.md }}>
          {!online ? <OfflineBanner testID="fsms-log-offline-banner" status="offline" /> : null}
          <OutletPicker outlets={outlets} outletId={outletId} onChange={choose} testID="fsms-log-outlets" />
          <DayStepper date={date} today={today} onChange={(day) => setChosenDay(day >= today ? null : day)} testID="fsms-log-day" />
        </View>
      </Group>
      <Group>{body}</Group>
    </Screen>
  );
}
