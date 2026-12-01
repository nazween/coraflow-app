import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Card,
  CheckRow,
  EmptyState,
  ErrorState,
  FloatingActionBar,
  ForbiddenState,
  Group,
  LinkButton,
  NavBar,
  OfflineBanner,
  Pill,
  Screen,
  Section,
  Segmented,
  SkeletonRow,
  Text,
  confirm,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
  type SegmentOption,
} from '@/ui';

import { isTripId } from '../../api';
import { useTrip } from '../../hooks';
import { useGoBack } from '../../navigation';
import type { TripDetail } from '../../types';
import { SECURITY_CAP } from '../components/HeaderButtons';
import {
  MARKED_LABEL,
  MARK_LABEL,
  MODE_LABEL,
  QUEUED_SENTENCE,
  markConfirm,
  presentLine,
} from '../format';
import { usePendingMark, usePendingRollCall, useRollCall } from '../hooks';
import { SECURITY_ROUTE } from '../navigation';
import { sendMark, sendRollCall, useBindManageClient } from '../outbox';
import { setMark, setMarks, useLocalMarks } from '../rollCallStore';
import { guestMarkKey, serverMarks, staffMarkKey, type MarkMap } from '../schemas';
import type { RollCall, RollMode } from '../types';

/** A row of the roll call is 56 pt high: big enough to hit with a thumb at the jetty, in the sun, with a glove on. */
export const ROW_HEIGHT = 56;
/** The room the floating bar needs at the bottom of the list. */
const BAR_ROOM = 124;

const MODE_OPTIONS: SegmentOption[] = [
  { value: 'depart', label: MODE_LABEL.depart },
  { value: 'return', label: MODE_LABEL.return },
];

export type SaveState = 'unsaved' | 'waiting' | 'saved' | 'none';

/** The direction a trip is in: Leaving until it has been marked as left, then Returning. */
export function defaultMode(trip: Pick<TripDetail, 'departed' | 'returned'> | undefined): RollMode {
  return trip?.departed && !trip.returned ? 'return' : 'depart';
}

/** What is on the screen for each person, in the order of the lists: the key, the words and whether they are ticked. */
export interface RollRow {
  key: string;
  name: string;
  detail: string | null;
}

export function staffRows(roll: RollCall): RollRow[] {
  return roll.staff.map((entry) => ({ key: staffMarkKey(entry.person.staff_id), name: entry.person.name, detail: entry.person.department ?? null }));
}

export function guestRows(roll: RollCall): RollRow[] {
  return roll.third_party.map((guest) => ({ key: guestMarkKey(guest.id), name: guest.name, detail: guest.organization ? `Guest · ${guest.organization}` : 'Guest' }));
}

/** The marks as the screen shows them: the ones waiting in the outbox (or the server's), with what was ticked here on top. */
export function effectiveMarks(base: MarkMap, local: MarkMap): MarkMap {
  return { ...base, ...local };
}

/** Whether something was ticked here that the base does not have. */
export function isDirty(base: MarkMap, local: MarkMap): boolean {
  return Object.keys(local).some((key) => local[key] !== (base[key] === true));
}

export function countPresent(keys: readonly string[], marks: MarkMap): number {
  return keys.reduce((total, key) => total + (marks[key] === true ? 1 : 0), 0);
}

/** Where the marks of this direction stand: ticked here only, waiting in the outbox, or on the server. */
export function saveStateOf({ dirty, waiting, serverHasMarks }: { dirty: boolean; waiting: boolean; serverHasMarks: boolean }): SaveState {
  if (dirty) return 'unsaved';
  if (waiting) return 'waiting';
  return serverHasMarks ? 'saved' : 'none';
}

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

export interface RollCallScreenProps {
  /** The trip's id, from the route. */
  id: string;
}

/**
 * `/m/trip/[id]/roll-call` (TRIP-15, TRIP-16): the gate's list. Leaving or Returning, every person and guest on the trip as one
 * 56 pt row to tick, and "3 of 12 present" at the top. "Save roll call" sends all the marks of that direction as one write; then
 * "Mark as left" (or "Mark as returned") tells everybody the trip has gone (or is back).
 *
 * It is used on shared gate phones, often with a poor signal: the ticks are kept in memory and the saved roll call in the outbox
 * (nothing is written anywhere else), and the screen says plainly what is only ticked here, what waits on this phone for a
 * connection and what the server has.
 */
export function RollCallScreen({ id }: RollCallScreenProps) {
  const allowed = useCan(SECURITY_CAP);
  const goBack = useGoBack(SECURITY_ROUTE);
  if (!allowed) {
    return (
      <Screen
        testID="trip-roll-call-forbidden-screen"
        navBar={<NavBar title="Roll call" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      >
        <Group>
          <ForbiddenState testID="trip-roll-call-forbidden" />
        </Group>
      </Screen>
    );
  }
  return <RollCallBody id={id} />;
}

function RollCallBody({ id }: RollCallScreenProps) {
  const client = useBindManageClient();
  const { space } = useTheme();
  const online = useIsOnline();
  const goBack = useGoBack(SECURITY_ROUTE);
  const valid = isTripId(id);
  const tripId = valid ? Number(id) : 0;

  const tripQuery = useTrip(id);
  const rollQuery = useRollCall(id);
  const trip = tripQuery.trip;
  const roll = rollQuery.roll;

  const [chosen, setChosen] = useState<RollMode | null>(null);
  // The direction the trip is in when the screen first knows the trip. It is fixed then: marking the trip as left must not turn
  // the screen over to Returning under the person's finger.
  const [opened, setOpened] = useState<RollMode | null>(null);
  if (opened === null && trip) setOpened(defaultMode(trip));
  const mode = chosen ?? opened ?? 'depart';
  const local = useLocalMarks(tripId, mode);
  const queued = usePendingRollCall(tripId, mode);
  const markKind = mode === 'depart' ? 'departed' : 'returned';
  const markWaiting = usePendingMark(tripId, markKind);
  const [saving, setSaving] = useState(false);
  const saveBusy = useRef(false);

  const rows = useMemo(() => ({ staff: roll ? staffRows(roll) : [], guests: roll ? guestRows(roll) : [] }), [roll]);
  const keys = useMemo(() => [...rows.staff, ...rows.guests].map((row) => row.key), [rows]);

  const server = useMemo(() => serverMarks(roll, mode), [roll, mode]);
  const base = queued.marks ?? server;
  const marks = effectiveMarks(base, local);
  const dirty = isDirty(base, local);
  const present = countPresent(keys, marks);
  const total = keys.length;
  const state = saveStateOf({ dirty, waiting: queued.marks !== null, serverHasMarks: Object.values(server).some(Boolean) });
  const everyone = total > 0 && present === total;

  const marked = trip ? (mode === 'depart' ? trip.departed : trip.returned) : false;

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };
  const navBar = <NavBar testID="trip-roll-call-nav" title="Roll call" largeTitle subtitle={trip?.name} leading={back} />;

  if (!valid) {
    return (
      <Screen testID="trip-roll-call-screen" navBar={navBar}>
        <Group>
          <EmptyState testID="trip-roll-call-not-found" title="We can't find that trip" message="It may have been removed." icon="map" tone="sand" />
        </Group>
      </Screen>
    );
  }

  const failure = rollQuery.isError ? rollQuery.error : null;
  if (!roll) {
    let body: React.ReactNode;
    if (failure && statusOf(failure) === 403) body = <ForbiddenState testID="trip-roll-call-forbidden" />;
    else if (failure && statusOf(failure) === 404) {
      body = <EmptyState testID="trip-roll-call-not-found" title="We can't find that trip" message="It may have been removed." icon="map" tone="sand" />;
    } else if (failure) {
      body = (
        <ErrorState
          testID="trip-roll-call-error"
          title="Couldn't load the roll call"
          error={failure as ErrorLike}
          onRetry={() => void rollQuery.refetch()}
          retrying={rollQuery.isRefetching}
        />
      );
    } else if (rollQuery.fetchStatus === 'paused') {
      body = <ErrorState testID="trip-roll-call-offline" title="Couldn't load the roll call" error={{ code: 'network' }} onRetry={() => void rollQuery.refetch()} />;
    } else {
      body = <SkeletonRow testID="trip-roll-call-skeleton" count={6} leading="circle" card />;
    }
    return (
      <Screen testID="trip-roll-call-screen" navBar={navBar}>
        {!online ? (
          <Group style={{ marginBottom: space.md }}>
            <OfflineBanner status="offline" />
          </Group>
        ) : null}
        <Group testID="trip-roll-call-state">{body}</Group>
      </Screen>
    );
  }

  const toggle = (key: string) => setMark(tripId, mode, key, marks[key] !== true);

  const tickEveryone = () => {
    const next: MarkMap = {};
    for (const key of keys) next[key] = !everyone;
    setMarks(tripId, mode, next);
  };

  const save = async () => {
    if (saveBusy.current || !roll) return;
    saveBusy.current = true;
    setSaving(true);
    try {
      const entryId = await sendRollCall(tripId, roll, mode, marks);
      // The phone could not save it: a toast has said so, and the ticks are still here. When it could, the ticks stay too: they
      // are what the screen shows until the server has the roll call (its handler then drops them), so nothing flickers.
      if (entryId === null) return;
      haptic('success');
      if (!online) toast({ message: QUEUED_SENTENCE, tone: 'info' });
    } finally {
      saveBusy.current = false;
      setSaving(false);
    }
  };

  const mark = async () => {
    if (!trip) return;
    const sure = await confirm({ ...markConfirm(mode, present, total) });
    if (!sure) return;
    await sendMark(client, trip, markKind);
  };

  const canMark = trip !== undefined && !dirty && !marked && !markWaiting;

  const renderRows = (list: RollRow[], testID: string) => (
    <Card testID={testID}>
      {list.map((row) => (
        <CheckRow
          key={row.key}
          testID={`trip-roll-call-row-${row.key}`}
          label={row.name}
          description={row.detail ?? undefined}
          value={marks[row.key] === true}
          onChange={() => toggle(row.key)}
          style={{ minHeight: ROW_HEIGHT, paddingHorizontal: space.lg }}
        />
      ))}
    </Card>
  );

  return (
    <Screen
      testID="trip-roll-call-screen"
      navBar={navBar}
      bottomInset={BAR_ROOM}
      onRefresh={() => Promise.all([tripQuery.refetch(), rollQuery.refetch()])}
    >
      {!online ? (
        <Group testID="trip-roll-call-offline-group" style={{ marginBottom: space.md }}>
          <OfflineBanner status="offline" />
        </Group>
      ) : null}

      <Group style={{ marginBottom: space.md }}>
        <Segmented
          testID="trip-roll-call-mode"
          accessibilityLabel="Roll call direction"
          options={MODE_OPTIONS}
          value={mode}
          onChange={(next) => setChosen(next as RollMode)}
        />
      </Group>

      <Group>
        <Card padded testID="trip-roll-call-summary">
          <View style={{ gap: space.sm }}>
            <Text role="title2" tone="lagoon" tabular accessibilityLiveRegion="polite" testID="trip-roll-call-count">
              {presentLine(present, total)}
            </Text>
            <SaveStatus state={state} online={online} />
            {total > 0 ? (
              <View style={{ alignItems: 'flex-start' }}>
                <LinkButton
                  testID="trip-roll-call-everyone"
                  label={everyone ? 'Clear all' : 'Tick everyone'}
                  accessibilityLabel={everyone ? 'Clear every tick' : 'Tick everyone as present'}
                  onPress={tickEveryone}
                />
              </View>
            ) : null}
          </View>
        </Card>
      </Group>

      {total === 0 ? (
        <Group>
          <EmptyState testID="trip-roll-call-empty" title="No one is on this trip yet" message="People who join, and guests, appear here to be ticked." icon="people" tone="fill" />
        </Group>
      ) : null}

      {rows.staff.length > 0 ? (
        <Group>
          <Section title="Staff" aside={String(rows.staff.length)}>
            {renderRows(rows.staff, 'trip-roll-call-staff')}
          </Section>
        </Group>
      ) : null}

      {rows.guests.length > 0 ? (
        <Group>
          <Section title="Guests" aside={String(rows.guests.length)}>
            {renderRows(rows.guests, 'trip-roll-call-guests')}
          </Section>
        </Group>
      ) : null}

      <FloatingActionBar
        testID="trip-roll-call-bar"
        secondary={{
          label: marked ? MARKED_LABEL[mode] : MARK_LABEL[mode],
          icon: marked ? 'check' : undefined,
          disabled: !canMark,
          onPress: () => void mark(),
        }}
        primary={{
          label: 'Save roll call',
          disabled: !dirty || total === 0 || saving,
          loading: saving,
          onPress: () => void save(),
        }}
      />
    </Screen>
  );
}

/** What is saved where: only ticked here, waiting on this phone for a connection, or on the server. Icon and words, never colour alone. */
function SaveStatus({ state, online }: { state: SaveState; online: boolean }) {
  const { space } = useTheme();
  if (state === 'none') return null;
  const pill =
    state === 'unsaved' ? (
      <Pill testID="trip-roll-call-status" tone="coral" icon="pencil" label="Not saved yet" />
    ) : state === 'waiting' ? (
      <Pill testID="trip-roll-call-status" tone="sky" icon="clock" label="Waiting to send" />
    ) : (
      <Pill testID="trip-roll-call-status" tone="teal" icon="cloud-check" label="Saved on the server" />
    );
  const line =
    state === 'unsaved'
      ? 'Press Save roll call to keep these ticks.'
      : state === 'waiting'
        ? online
          ? 'Sending to the server.'
          : 'Saved on this phone. It is sent when you are back online.'
        : null;
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
      {pill}
      {line ? (
        <Text role="caption" tone="muted" testID="trip-roll-call-status-line">
          {line}
        </Text>
      ) : null}
    </View>
  );
}
