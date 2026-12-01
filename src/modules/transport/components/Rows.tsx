import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatDate } from '@/lib/format';
import { Button, Card, Pill, Row, Text, useTheme } from '@/ui';

import { dollars, litres, numberText, peopleText } from '../format';
import { REFUSED_FALLBACK, refusalFor, type QueuedRefuel, type QueuedTrip } from '../outbox';
import type { Refuel, Trip } from '../schemas';

// ---------------------------------------------------------------------------------------------------------
// What a trip says
// ---------------------------------------------------------------------------------------------------------

/** The day of a trip as a list shows it: "22 Nov", with the year when it is not this one. */
const dayText = (date: string) => formatDate(date, { year: 'auto' }) || 'No date';

/** The first small line of a trip: its day and its two clocks. "22 Nov · 15:30–16:10". */
export function tripLine(trip: Pick<Trip, 'date' | 'departure' | 'arrival'>): string {
  const clocks = trip.departure || trip.arrival ? `${trip.departure || '–'}–${trip.arrival || '–'}` : '';
  return clocks === '' ? dayText(trip.date) : `${dayText(trip.date)} · ${clocks}`;
}

/** The second small line: the fuel, the people and the department. "28 L · 8 guests · 1 staff · FO". */
export function tripFacts(trip: Pick<Trip, 'fuel_liters' | 'guests' | 'staff' | 'department'>): string {
  return [litres(trip.fuel_liters), peopleText(trip.guests, trip.staff), trip.department || 'No department'].filter((part) => part !== '').join(' · ');
}

/** What a screen reader says for a trip on a list: "Airport to resort, 22 Nov, 15:30 to 16:10, 28 litres, 8 guests, 1 staff, FO, $42.00". */
export function tripLabel(trip: Trip): string {
  const guests = trip.guests > 0 ? `${numberText(trip.guests)} ${trip.guests === 1 ? 'guest' : 'guests'}` : '';
  const staff = trip.staff > 0 ? `${numberText(trip.staff)} staff` : '';
  return [
    trip.route || 'No route',
    formatDate(trip.date, { year: 'auto' }) || 'no date',
    trip.departure && trip.arrival ? `${trip.departure} to ${trip.arrival}` : '',
    `${numberText(trip.fuel_liters)} litres`,
    guests,
    staff,
    trip.department || 'no department',
    trip.fuel_cost > 0 ? dollars(trip.fuel_cost) : 'no cost',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

/** A waiting trip as the facts of a trip: what was queued, with none of the server's arithmetic. */
function queuedFacts(body: QueuedTrip['body']): { line: string; facts: string } {
  const trip = {
    date: body.date,
    departure: body.departure,
    arrival: body.arrival,
    fuel_liters: body.fuel_liters ?? 0,
    guests: body.guests ?? 0,
    staff: body.staff ?? 0,
    department: body.department ?? '',
  };
  return { line: tripLine(trip), facts: tripFacts(trip) };
}

// ---------------------------------------------------------------------------------------------------------
// Rows of the trip list
// ---------------------------------------------------------------------------------------------------------

export interface ServerTripRowProps {
  trip: Trip;
  onOpen: (trip: Trip) => void;
}

/** A trip the server holds. Its cost stands on the right; the whole row opens the trip. */
export function ServerTripRow({ trip, onOpen }: ServerTripRowProps) {
  return (
    <Row
      testID={`transport-trip-${trip.id}`}
      icon="boat"
      iconTone="sand"
      title={trip.route || 'No route'}
      subtitle={`${tripLine(trip)}\n${tripFacts(trip)}`}
      value={trip.fuel_cost > 0 ? dollars(trip.fuel_cost) : '–'}
      onPress={() => onOpen(trip)}
      accessibilityLabel={tripLabel(trip)}
      accessibilityHint="Opens the trip"
    />
  );
}

/**
 * A trip that waits on the phone. It is not a button: there is nothing on the server to open yet. The row shows what was typed and
 * none of the server's arithmetic (no engine hours, no cost): those come with the answer.
 */
export function QueuedTripRow({ row }: { row: QueuedTrip }) {
  const { space } = useTheme();
  const { line, facts } = queuedFacts(row.body);
  return (
    <Row
      testID={`transport-trip-waiting-${row.entry.id}`}
      icon="boat"
      iconTone="sky"
      title={row.body.route || 'No route'}
      subtitle={`${line}\n${facts}`}
      // No cost yet: the server works it out when the trip is sent.
      value="–"
      trailing={<Pill tone="sky" icon="cloud-off" label="Waiting to send" style={{ marginBottom: space.xs }} />}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------
// A refused trip or refuel
// ---------------------------------------------------------------------------------------------------------

export interface RefusedRowProps {
  /** Which of the two it is, for the names of its buttons. */
  what: 'trip' | 'refuel';
  entryId: string;
  title: string;
  facts: string;
  onFix: () => void;
  onThrow: () => void;
  testID: string;
}

const styles = StyleSheet.create({
  refusedHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  refusedTitle: {
    flex: 1,
  },
  refusedActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 12,
  },
});

/**
 * A trip or refuel the server refused for good, with the server's own sentence. It is not a row of the list: it takes a small card
 * of its own, with the two ways out. Until its sentence is read back from the store (after a restart) the card says only that the
 * server refused it.
 */
export function RefusedRow({ what, entryId, title, facts, onFix, onThrow, testID }: RefusedRowProps) {
  const sentence = refusalFor(entryId) ?? REFUSED_FALLBACK;
  return (
    <Card padded testID={testID} style={{ marginBottom: 12 }}>
      <View style={styles.refusedHead}>
        <Text role="callout" style={styles.refusedTitle}>
          {title}
        </Text>
        <Pill tone="danger" icon="alert" label="Not sent" testID={`${testID}-pill`} />
      </View>
      {facts !== '' ? (
        <Text role="caption" tone="muted" style={{ marginTop: 2 }}>
          {facts}
        </Text>
      ) : null}
      <Text role="subhead" tone="danger" accessibilityRole="alert" testID={`${testID}-sentence`} style={{ marginTop: 8 }}>
        {sentence}
      </Text>
      <View style={styles.refusedActions}>
        <Button testID={`transport-${what}-fix-${entryId}`} label="Edit and send again" size="sm" variant="secondary" onPress={onFix} />
        <Button testID={`transport-${what}-throw-${entryId}`} label="Throw away" size="sm" variant="danger" onPress={onThrow} />
      </View>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Rows of the refuel list
// ---------------------------------------------------------------------------------------------------------

/** The small line of a refuel: its day, what was requested, and the remarks. "18 Nov · 400 L requested · At the jetty". */
export function refuelLine(refuel: Pick<Refuel, 'date' | 'requested_amount' | 'remarks'>): string {
  return [dayText(refuel.date), `${litres(refuel.requested_amount)} requested`, refuel.remarks].filter((part) => part !== '').join(' · ');
}

export function refuelTitle(refuel: Pick<Refuel, 'actual_amount'>): string {
  return `${litres(refuel.actual_amount)} added`;
}

/** What a screen reader says for a refuel on a list. */
export function refuelLabel(refuel: Pick<Refuel, 'date' | 'requested_amount' | 'actual_amount' | 'remarks'>): string {
  return [
    `Refuel on ${formatDate(refuel.date, { year: 'auto' }) || 'no date'}`,
    `${numberText(refuel.actual_amount)} litres added`,
    `${numberText(refuel.requested_amount)} requested`,
    refuel.remarks,
  ]
    .filter((part) => part !== '')
    .join(', ');
}

export interface ServerRefuelRowProps {
  refuel: Refuel;
  /** Asks whether to delete it. Left out in a locked month, where the row is read only. */
  onDelete?: ((refuel: Refuel) => void) | undefined;
  /** Without a connection the Delete button is off: taking a refuel off the log needs the server. Default true. */
  online?: boolean;
}

/**
 * A refuel the server holds. The row itself is plain content; its Delete button is the way to take it off the log, and the screen
 * asks first.
 */
export function ServerRefuelRow({ refuel, onDelete, online = true }: ServerRefuelRowProps) {
  const { space } = useTheme();
  return (
    <Row
      testID={`transport-refuel-${refuel.id}`}
      icon="bottle"
      iconTone="teal"
      title={refuelTitle(refuel)}
      subtitle={refuelLine(refuel)}
      accessibilityLabel={refuelLabel(refuel)}
      trailing={
        onDelete ? (
          <Button
            testID={`transport-refuel-delete-${refuel.id}`}
            label="Delete"
            icon="x"
            size="sm"
            variant="danger"
            accessibilityLabel="Delete this refuel"
            accessibilityHint={online ? 'Asks first, then takes the refuel off the log' : 'Needs a connection'}
            disabled={!online}
            onPress={() => onDelete(refuel)}
            style={{ marginBottom: space.xs }}
          />
        ) : undefined
      }
    />
  );
}

/** A refuel that waits on the phone. It is not a button. */
export function QueuedRefuelRow({ row }: { row: QueuedRefuel }) {
  const { space } = useTheme();
  return (
    <Row
      testID={`transport-refuel-waiting-${row.entry.id}`}
      icon="bottle"
      iconTone="sky"
      title={refuelTitle({ actual_amount: row.body.actual_amount })}
      subtitle={refuelLine({ date: row.body.date, requested_amount: row.body.requested_amount, remarks: row.body.remarks ?? '' })}
      trailing={<Pill tone="sky" icon="cloud-off" label="Waiting to send" style={{ marginBottom: space.xs }} />}
    />
  );
}
