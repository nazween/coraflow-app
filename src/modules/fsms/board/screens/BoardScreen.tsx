import React, { useMemo, useState, type RefObject } from 'react';
import { View } from 'react-native';

import { formatDay, todayYmd } from '@/features/datetime';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  LinkButton,
  NavBar,
  OfflineBanner,
  Pill,
  Row,
  Screen,
  Section,
  SkeletonRow,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { REFUSED_FALLBACK, dismissRefused, linesOfTile, queuedLines, refusalFor, useBindFsmsClient, useRefusals, type QueuedLine } from '../../outbox';
import type { FsmsTile } from '../../schemas';
import { Checklist } from '../components/Checklist';
import { DayStepper } from '../components/DayStepper';
import { EntryFormSheet, type EntryTarget } from '../components/EntryFormSheet';
import { OutletPicker } from '../components/OutletPicker';
import { StateFrame } from '../components/StateFrame';
import { TileGrid } from '../components/TileGrid';
import { clampToToday, monthOf, periodLabel, periodStart } from '../dates';
import { cleanedToday, countBoard, openSlotOf, serviceTimeRows, staffNames } from '../format';
import {
  dayLogRoute,
  isForbiddenError,
  recordRoute,
  sheetRoute,
  useBoard,
  useFsmsBootstrap,
  useGoBack,
  useOpen,
  useOutletChoice,
} from '../hooks';
import { isLocked, stateLook } from '../status';

export const OFFLINE_SHARED_MESSAGE = "You're offline. This phone is shared, so nothing is kept on it. The board shows again when you are back online.";
export const OFFLINE_EMPTY_MESSAGE = "You're offline and the board isn't saved on this phone yet. It shows when you are back online.";
export const READ_ONLY_TITLE = 'You can view this board.';
export const READ_ONLY_MESSAGE = 'To fill in forms, ask an FSMS admin to give you the forms you do.';
/** How many team members the board lists before "Show all". */
export const STAFF_SHOWN = 6;

export interface BoardScreenProps {
  /** An outlet the route names (it must be one the server lists): the board opens on it. */
  outlet?: number | null;
}

/**
 * The food safety board (FSMS-01, FSMS-02): the outlet and the day, the strip of counts, the tiles of the outlet in their sections
 * with their status as an icon and a word, the cleaning areas, the team and the service times.
 *
 *  - The outlet picker offers only the outlets the server lists, and the pick is remembered per person. The day stepper stops at
 *    today: nothing can be recorded for a day that has not come.
 *  - A tile opens the entry form for a person who may fill that form in (the form in `me.forms`, `fsms.enter`, the tile's
 *    `can_enter`), else the record. A person who may only read sees no Save anywhere.
 *  - The board is read again when the screen comes back into focus and when a notice about food safety arrives (the registry's
 *    `onNotice`); the pulse covers a phone with no socket. Offline, the saved board stays on screen.
 *  - A line saved without a connection shows "Waiting to send" on its tile, and a line the server refused shows its sentence.
 *    Throwing a refused line away asks first. A refused line that is on no tile on screen is said above the tiles.
 */
export function BoardScreen({ outlet = null }: BoardScreenProps) {
  const { space } = useTheme();
  useBindFsmsClient();
  const goBack = useGoBack('/(tabs)/home');
  const open = useOpen();
  const online = useIsOnline();
  const shared = useIsSharedDevice();
  const access = useCan('fsms.access');
  const mayEnter = useCan('fsms.enter');
  const bootstrap = useFsmsBootstrap();
  const fsms = bootstrap.data?.data ?? null;
  const outlets = useMemo(() => fsms?.outlets ?? [], [fsms]);
  const { outletId, choose } = useOutletChoice(outlets, outlet);

  const today = todayYmd();
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const date = clampToToday(chosenDay ?? today, today);
  const board = useBoard(outletId, date);
  const data = board.data?.data ?? null;

  const outbox = useOutbox('fsms');
  const lines = useMemo(() => queuedLines(outbox.entries), [outbox.entries]);
  useRefusals(lines);
  const waiting = lines.filter((line) => line.waiting).length;

  const [target, setTarget] = useState<EntryTarget | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  // The tile that opened the form: focus goes back to it when the sheet closes.
  const [opener, setOpener] = useState<RefObject<View | null> | null>(null);
  const [allStaff, setAllStaff] = useState(false);

  if (!access) {
    return (
      <StateFrame title="Food safety" onBack={goBack} testID="fsms-forbidden-screen">
        <ForbiddenState testID="fsms-forbidden" />
      </StateFrame>
    );
  }
  if (bootstrap.isError && isForbiddenError(bootstrap.error)) {
    return (
      <StateFrame title="Food safety" onBack={goBack} testID="fsms-forbidden-screen">
        <ForbiddenState testID="fsms-forbidden" />
      </StateFrame>
    );
  }
  if (!fsms) {
    return (
      <StateFrame title="Food safety" onBack={goBack} testID="fsms-loading-screen">
        {bootstrap.isError ? (
          <ErrorState
            testID="fsms-error"
            error={bootstrap.error as ErrorLike}
            title="Couldn't load food safety"
            onRetry={() => void bootstrap.refetch()}
            retrying={bootstrap.isRefetching}
          />
        ) : !online || bootstrap.fetchStatus === 'paused' ? (
          <EmptyState
            testID="fsms-offline"
            icon="cloud-off"
            tone="fill"
            title="No connection"
            message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
          />
        ) : (
          <SkeletonRow testID="fsms-skeleton" count={4} leading="circle" card />
        )}
      </StateFrame>
    );
  }
  if (outlets.length === 0) {
    return (
      <StateFrame title="Food safety" onBack={goBack} testID="fsms-no-outlet-screen">
        <EmptyState
          testID="fsms-no-outlet"
          icon="building"
          tone="fill"
          title="No outlet yet"
          message={fsms.me.is_admin ? 'Add an outlet and its equipment in Settings.' : 'An FSMS admin needs to add an outlet and the equipment in Settings.'}
        />
      </StateFrame>
    );
  }

  const canEnterTile = (tile: FsmsTile): boolean => mayEnter && tile.can_enter && fsms.me.forms.includes(tile.form);
  const anyCanEnter = data ? data.tiles.some(canEnterTile) : mayEnter && fsms.me.forms.length > 0;

  const linesOf = (tile: FsmsTile): QueuedLine[] => linesOfTile(lines, tile, outletId);

  // A refused line of this outlet that is on no tile on screen (saved for a day that has passed, or for equipment that is no longer
  // there) would leave no trace but one toast. It is said above the tiles instead, with a way to the day it was saved for. Only once
  // the board is on screen: while it loads, or when it did not load, no tile is known and no line is "on none".
  const onTiles = new Set(data ? data.tiles.flatMap((tile) => linesOf(tile)) : []);
  const cadenceOf = (line: QueuedLine) => fsms.forms[line.body.form]?.cadence ?? 'day';
  const periodOf = (line: QueuedLine) => periodStart(cadenceOf(line), line.body.date);
  const elsewhere = data ? lines.filter((line) => line.refused && line.body.outlet_id === outletId && !onTiles.has(line)) : [];

  const openTile = (tile: FsmsTile, from: RefObject<View | null>) => {
    const form = fsms.forms[tile.form];
    if (form && canEnterTile(tile) && !isLocked(tile.record?.status)) {
      setOpener(from);
      setTarget({ tile, form, slot: openSlotOf(tile) });
      setFormOpen(true);
      return;
    }
    if (tile.record) {
      open(recordRoute(tile.record.id));
      return;
    }
    toast({ message: 'Nothing is recorded here yet. To fill it in, ask an FSMS admin to give you this form.', tone: 'info' });
  };

  const fix = (line: QueuedLine, tile: FsmsTile) => {
    const form = fsms.forms[tile.form];
    if (!form) return;
    setTarget({ tile, form, retry: line });
    setFormOpen(true);
  };

  const counts = data ? countBoard(data.tiles) : null;
  const serverToday = data?.today ?? today;
  const pastDay = date !== serverToday;
  const team = data ? staffNames(data) : [];
  const times = data ? serviceTimeRows(data.service_times, fsms.services) : [];
  const targetForm = target?.form ?? null;

  const strip = counts ? (
    <View testID="fsms-strip" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      <Pill testID="fsms-strip-missed" label={`Missed ${counts.missed}`} icon={stateLook('missed').icon} tone={counts.missed > 0 ? 'danger' : 'grey'} />
      <Pill testID="fsms-strip-due" label={`Due now ${counts.due}`} icon={stateLook('due').icon} tone={counts.due > 0 ? 'sky' : 'grey'} />
      <Pill testID="fsms-strip-deviations" label={`Deviations ${counts.deviations}`} icon={stateLook('deviation').icon} tone={counts.deviations > 0 ? 'coral' : 'grey'} />
      <Pill testID="fsms-strip-done" label={`Done ${counts.done} of ${counts.expected}`} icon={stateLook('ok').icon} tone="teal" />
    </View>
  ) : null;

  let body: React.ReactNode;
  if (data === null) {
    if (board.isError && isForbiddenError(board.error)) {
      body = <ForbiddenState testID="fsms-board-forbidden" />;
    } else if (board.isError) {
      body = (
        <ErrorState
          testID="fsms-board-error"
          error={board.error as ErrorLike}
          title="Couldn't load the board"
          onRetry={() => void board.refetch()}
          retrying={board.isRefetching}
        />
      );
    } else if (!online || board.fetchStatus === 'paused') {
      body = (
        <EmptyState
          testID="fsms-board-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message={shared ? OFFLINE_SHARED_MESSAGE : OFFLINE_EMPTY_MESSAGE}
        />
      );
    } else {
      body = <SkeletonRow testID="fsms-board-skeleton" count={4} leading="square" card />;
    }
  } else if (data.tiles.length === 0) {
    body = (
      <EmptyState
        testID="fsms-board-empty"
        icon="clip"
        tone="fill"
        title="Nothing set up for this outlet"
        message={fsms.me.is_admin ? 'Add equipment and choose the forms in Settings.' : 'An FSMS admin needs to add equipment and forms in Settings.'}
      />
    );
  } else {
    body = (
      <TileGrid
        tiles={data.tiles}
        serviceTimes={data.service_times}
        linesOf={linesOf}
        canEnterTile={canEnterTile}
        refusal={refusalFor}
        onOpen={openTile}
        onRecord={(tile) => tile.record && open(recordRoute(tile.record.id))}
        onSheet={(tile) => outletId !== null && open(sheetRoute(outletId, tile.key, monthOf(tile.date)))}
        onFix={fix}
        onDismiss={(line) => void dismissRefused(line.entry.id)}
      />
    );
  }

  // Above the tiles: a refused line of another day (or of equipment that is gone) with the server's sentence. Its action goes to the
  // day it was saved for, where its tile shows it; when that is the day on screen and no tile holds it, it can be thrown away there.
  const refusalsAboveTiles = elsewhere.map((line) => {
    const cadence = cadenceOf(line);
    const samePeriod = periodOf(line) === periodStart(cadence, date);
    return (
      <Banner
        key={line.entry.id}
        testID={`fsms-refused-elsewhere-${line.entry.id}`}
        tone="danger"
        icon="alert"
        title={`A line for ${periodLabel(cadence, periodOf(line))} was not saved.`}
        message={refusalFor(line.entry.id) ?? REFUSED_FALLBACK}
        action={
          samePeriod
            ? { label: 'Throw it away', onPress: () => void dismissRefused(line.entry.id) }
            : { label: 'Go to that day', onPress: () => setChosenDay(line.body.date) }
        }
      />
    );
  });

  return (
    <Screen
      testID="fsms-screen"
      onRefresh={() => Promise.all([board.refetch(), bootstrap.refetch()])}
      navBar={
        <NavBar
          testID="fsms-nav"
          title="Food safety"
          largeTitle
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          trailing={
            outletId !== null
              ? { icon: 'history', label: 'Records of the day', testID: 'fsms-day-log', onPress: () => open(dayLogRoute(outletId, date)) }
              : undefined
          }
        />
      }
    >
      <Group>
        <View style={{ gap: space.md }}>
          {!online || waiting > 0 ? <OfflineBanner testID="fsms-offline-banner" status={online ? 'online' : 'offline'} pendingCount={waiting} /> : null}
          <OutletPicker outlets={outlets} outletId={outletId} onChange={choose} />
          <DayStepper date={date} today={today} onChange={(day) => setChosenDay(day >= today ? null : day)} />
          {pastDay ? (
            <Banner
              testID="fsms-past-banner"
              tone="warn"
              icon="info"
              title={`You are looking at ${formatDay(date)}.`}
              message={fsms.me.can_verify ? 'Changes are recorded with your name.' : 'Past days can be changed only by an FSMS admin or verifier.'}
              action={{ label: 'Back to today', onPress: () => setChosenDay(null) }}
            />
          ) : null}
          {strip}
          {data && data.tiles.length > 0 && !anyCanEnter ? <Banner testID="fsms-read-only" tone="warn" icon="info" title={READ_ONLY_TITLE} message={READ_ONLY_MESSAGE} /> : null}
        </View>
      </Group>

      <Group>
        {refusalsAboveTiles.length > 0 ? <View style={{ gap: space.md, marginBottom: space.md }}>{refusalsAboveTiles}</View> : null}
        {body}
      </Group>

      {data && data.checklist.length > 0 ? (
        <Group>
          <Section title="Cleaning areas" aside={`${data.checklist.length}`}>
            <Checklist items={data.checklist} cleanedToday={cleanedToday(data.tiles)} />
          </Section>
        </Group>
      ) : null}

      {data && team.length > 0 ? (
        <Group>
          <Section title="Staff on duty" aside="Kitchen team of this outlet">
            <Card testID="fsms-staff">
              {(allStaff ? team : team.slice(0, STAFF_SHOWN)).map((name, index) => (
                <Row key={`${name}-${index}`} title={name} icon="me" iconTone="fill" chevron={false} />
              ))}
            </Card>
            {team.length > STAFF_SHOWN ? (
              <LinkButton
                testID="fsms-staff-toggle"
                label={allStaff ? 'Show fewer' : `Show all ${team.length}`}
                onPress={() => setAllStaff((value) => !value)}
                style={{ alignSelf: 'flex-start', marginTop: space.xs }}
              />
            ) : null}
          </Section>
        </Group>
      ) : null}

      {data && times.length > 0 ? (
        <Group footer="A service's checks count as missed three hours after it starts.">
          <Section title="Service times">
            <Card testID="fsms-service-times">
              {times.map((row) => (
                <Row key={row.key} title={row.label} value={row.time} icon="clock" iconTone="sky" chevron={false} />
              ))}
            </Card>
          </Section>
        </Group>
      ) : null}

      <EntryFormSheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        target={target}
        opener={opener ?? undefined}
        outletId={outletId ?? 0}
        date={date}
        today={today}
        staff={data?.staff ?? []}
        checklist={data?.checklist ?? []}
        canSave={targetForm !== null && target !== null && canEnterTile(target.tile)}
      />
    </Screen>
  );
}
