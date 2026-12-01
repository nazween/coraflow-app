/**
 * The outbox side of the transport log: the sentence of a refused trip or refuel (in memory and in the store, so it is still said
 * after a restart), which entries of the outbox are this module's rows and which of them belong to the shown month, and what the
 * handlers do when the server answers (the server's row and balance go into the cached month, the month and the report are marked
 * stale) or refuses (the sentence is kept for the row and said once).
 *
 * The flow itself (a trip logged with no signal, sent once after the phone is back) is in TripFormScreen.flow.test.tsx and
 * TransportHomeScreen.flow.test.tsx.
 */
import React from 'react';
import { Text } from 'react-native';
import { screen, waitFor } from '@testing-library/react-native';
import { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry, OutboxState } from '@/lib/outbox';
import { kv } from '@/lib/storage';
import { createTestQueryClient, renderWithApp } from '@/testing';
import { toast } from '@/ui';

import { KIND_REFUEL_CREATE, KIND_TRIP_CREATE } from '../api';
import { transportKeys } from '../keys';
import {
  REFUSED_FALLBACK,
  bindTransportClient,
  queuedRefuels,
  queuedTrips,
  refusalFor,
  refusalSentence,
  resetTransportOutbox,
  transportOutbox,
  useRefusals,
  type QueuedRefuel,
} from '../outbox';
import { parseMonth, type TransportMonth } from '../schemas';
import { MONTH, PREVIOUS, createPortal, monthAnswer, rawRefuel, rawTrip } from '../testing/portal';

jest.mock('@/ui', () => ({
  ...jest.requireActual('@/ui'),
  toast: jest.fn(),
}));
const mockToast = toast as unknown as jest.Mock;

const tripBody = { date: '2026-11-22', departure: '10:00', arrival: '10:40', route: 'Jetty run', fuel_liters: 15 };

const entry = (overrides: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: 'e-1',
  userId: '9001',
  module: 'transport',
  kind: KIND_TRIP_CREATE,
  method: 'POST',
  path: '/transport/trips',
  body: tripBody,
  files: [],
  dependsOn: null,
  notBefore: null,
  createdAt: 1,
  attempts: 0,
  nextAt: null,
  state: 'pending',
  lastError: null,
  ...overrides,
});

/** What a screen does with a refused row: keep up with its sentence, and say it. */
function RefusedRow({ id }: { id: string }) {
  useRefusals([refusedRow(id)]);
  return <Text testID="sentence">{refusalFor(id) ?? REFUSED_FALLBACK}</Text>;
}

const refusedRow = (id: string): QueuedRefuel => ({
  entry: entry({ id, kind: KIND_REFUEL_CREATE, state: 'dead' }),
  body: { date: '2026-11-22', requested_amount: 400, actual_amount: 380 },
  waiting: false,
  refused: true,
});

const stored = (id: string) => kv.get<string>(`transport.refusal.${id}`);

/** A client with the two months of the stand-in portal in its cache, as the home screen leaves them. */
function cachedClient(): QueryClient {
  const client = createTestQueryClient();
  const portal = createPortal();
  for (const month of [PREVIOUS, MONTH]) {
    client.setQueryData(transportKeys.month(month), { data: parseMonth(monthAnswer(portal, month))!, meta: {} });
  }
  return client;
}

const monthIn = (client: QueryClient, month: string) => client.getQueryData<{ data: TransportMonth }>(transportKeys.month(month))!.data;

beforeEach(() => {
  mockToast.mockClear();
  resetTransportOutbox();
});

afterEach(async () => {
  for (const id of ['e-2', 'e-3', 'e-4', 'e-5', 'e-6']) await kv.remove(`transport.refusal.${id}`).catch(() => undefined);
});

describe('the sentence of a refused trip or refuel', () => {
  it("is the server's own sentence, as it came", () => {
    expect(refusalSentence({ status: 422, code: 'validation_failed', message: 'Cannot add 800L. Current balance is 100L, only 600L of space available in the 700L tank.' })).toBe(
      'Cannot add 800L. Current balance is 100L, only 600L of space available in the 700L tank.',
    );
    expect(refusalSentence({ status: 409, code: 'conflict', reason: 'month_locked', message: '  Cannot add trip to a locked month  ' })).toBe('Cannot add trip to a locked month');
    expect(refusalSentence({ status: 403, code: 'forbidden', message: 'No boat duty for you.' })).toBe('No boat duty for you.');
  });

  it('falls back to a field message, then to words made from the status', () => {
    expect(refusalSentence({ status: 422, fields: { date: ['The date field is required.'] } })).toBe('The date field is required.');
    expect(refusalSentence({ status: 403 })).toBe("You can't save this to the boat log.");
    expect(refusalSentence({ status: 404 })).toBe("We can't find that trip or refuel. It may have been removed.");
    expect(refusalSentence({ status: 422 })).toBe(REFUSED_FALLBACK);
    expect(refusalSentence({})).toBe(REFUSED_FALLBACK);
  });
});

describe('which entries are rows of this module', () => {
  it('keeps the trips that wait and the trips that were refused, and drops everything else', () => {
    const rows = queuedTrips(
      [
        entry({ id: 'a', state: 'pending' }),
        entry({ id: 'b', state: 'sending' }),
        entry({ id: 'c', state: 'dead' }),
        entry({ id: 'd', state: 'done' }),
        entry({ id: 'e', module: 'buggy' }),
        entry({ id: 'f', kind: KIND_REFUEL_CREATE }),
        entry({ id: 'g', body: null }),
        entry({ id: 'h', body: { date: '2026-11-22', departure: '10:00' } }),
        entry({ id: 'i', kind: KIND_REFUEL_CREATE, body: { date: '2026-11-22', requested_amount: 400, actual_amount: 380 }, state: 'pending' }),
      ],
      MONTH,
    );
    expect(rows.map((row) => [row.entry.id, row.waiting, row.refused])).toEqual([
      ['a', true, false],
      ['b', true, false],
      ['c', false, true],
    ]);
    expect(rows[0].body).toEqual(tripBody);
  });

  it('keeps only the rows of the shown month, by the date they were logged for', () => {
    const rows = queuedTrips(
      [
        entry({ id: 'a', body: { ...tripBody, date: '2026-10-30' } }),
        entry({ id: 'b', body: tripBody }),
        entry({ id: 'c', body: { ...tripBody, date: '2026-12-01' }, state: 'dead' }),
      ],
      MONTH,
    );
    expect(rows.map((row) => row.entry.id)).toEqual(['b']);
    expect(queuedTrips([entry({ id: 'b' })], PREVIOUS)).toEqual([]);
  });

  it('tells a refuel the same way, by its own kind', () => {
    const refuel = { date: '2026-11-21', requested_amount: 300, actual_amount: 280, remarks: 'Top-up' };
    const rows = queuedRefuels(
      [
        entry({ id: 'a', kind: KIND_REFUEL_CREATE, body: refuel, state: 'dead' }),
        entry({ id: 'b', kind: KIND_REFUEL_CREATE, body: { ...refuel, date: '2026-10-21' } }),
        entry({ id: 'c', body: tripBody }),
      ],
      MONTH,
    );
    expect(rows.map((row) => [row.entry.id, row.waiting, row.refused])).toEqual([['a', false, true]]);
    expect(rows[0].body).toEqual(refuel);
  });
});

describe('the sentence after a restart', () => {
  it('is kept in the store under the entry id, and is read back by a screen that shows the row', async () => {
    bindTransportClient(createTestQueryClient());
    const sentence = 'Cannot add 800L. Current balance is 100L, only 600L of space available in the 700L tank.';
    transportOutbox[KIND_REFUEL_CREATE].onRejected?.(entry({ id: 'e-4', kind: KIND_REFUEL_CREATE, state: 'dead' }), {
      status: 422,
      code: 'validation_failed',
      message: sentence,
    });
    expect(await stored('e-4')).toBe(sentence);
    expect(refusalFor('e-4')).toBe(sentence);

    // A restart: nothing is in memory any more, the store still has it, and the screen that shows the row reads it back.
    resetTransportOutbox();
    expect(refusalFor('e-4')).toBeNull();
    await renderWithApp(<RefusedRow id="e-4" />);
    expect(await screen.findByTestId('sentence')).toHaveTextContent(sentence);
  });
});

describe('what the handlers do with an answer', () => {
  it('puts the server\'s trip and balance into the cached month, in the server\'s order, and counts it in the totals', () => {
    const client = cachedClient();
    bindTransportClient(client);
    transportOutbox[KIND_TRIP_CREATE].onDone?.(entry(), {
      trip: rawTrip({ id: 900, date: '2026-11-22', departure: '10:00', arrival: '10:40', engine_hours: 0.67, fuel_liters: 15, fuel_cost: 22.5, guests: 0, staff: 0 }),
      current_fuel: 627,
    });
    const month = monthIn(client, MONTH);
    // The server's order: by date, then by departure.
    expect(month.trips.map((trip) => trip.id)).toEqual([501, 900, 502]);
    expect(month.trips[1]).toMatchObject({ id: 900, engine_hours: 0.67, fuel_cost: 22.5 });
    expect(month.current_fuel).toBe(627);
    expect(month.totals).toEqual({ trips: 3, fuel: 73, cost: 109.5, guests: 14, staff: 3, refueled: 380 });
    // The other month is not touched.
    expect(monthIn(client, PREVIOUS).trips.map((trip) => trip.id)).toEqual([400]);
    // The person hears that the trip is on the server.
    expect(mockToast).toHaveBeenCalledWith({ message: 'Trip added', tone: 'success' });
  });

  it("adds the month of a trip to the months on offer when the phone's copy of that month did not list it", () => {
    const client = cachedClient();
    bindTransportClient(client);
    const later = parseMonth({ ...monthAnswer(createPortal(), '2026-12'), available_months: [PREVIOUS, MONTH] })!;
    expect(later.available_months).toEqual([PREVIOUS, MONTH]);
    client.setQueryData(transportKeys.month('2026-12'), { data: later, meta: {} });
    transportOutbox[KIND_TRIP_CREATE].onDone?.(entry({ body: { ...tripBody, date: '2026-12-02' } }), {
      trip: rawTrip({ id: 901, date: '2026-12-02', departure: '10:00', arrival: '10:40' }),
      current_fuel: 642,
    });
    const month = monthIn(client, '2026-12');
    expect(month.trips.map((trip) => trip.id)).toEqual([901]);
    expect(month.available_months).toEqual([PREVIOUS, MONTH, '2026-12']);
    // The running month is not touched by a trip logged in December.
    expect(monthIn(client, MONTH).trips).toHaveLength(2);
  });

  it('puts a refuel, the balance and the refuelled litres into the month', () => {
    const client = cachedClient();
    bindTransportClient(client);
    transportOutbox[KIND_REFUEL_CREATE].onDone?.(entry({ kind: KIND_REFUEL_CREATE, body: { date: '2026-11-22', requested_amount: 300, actual_amount: 58 } }), {
      refuel: rawRefuel({ id: 800, date: '2026-11-22', requested_amount: 300, actual_amount: 58 }),
      current_fuel: 700,
    });
    const month = monthIn(client, MONTH);
    expect(month.refuels.map((refuel) => refuel.id)).toEqual([77, 800]);
    expect(month.current_fuel).toBe(700);
    expect(month.totals.refueled).toBe(438);
    expect(mockToast).toHaveBeenCalledWith({ message: 'Refuel added', tone: 'success' });
  });

  it('changes a trip that is already in the month instead of adding it twice', () => {
    const client = cachedClient();
    bindTransportClient(client);
    transportOutbox[KIND_TRIP_CREATE].onDone?.(entry(), { trip: rawTrip({ id: 501, fuel_liters: 31 }), current_fuel: 641 });
    const month = monthIn(client, MONTH);
    expect(month.trips.map((trip) => trip.id)).toEqual([501, 502]);
    expect(month.trips[0].fuel_liters).toBe(31);
    expect(month.totals.trips).toBe(2);
    expect(month.totals.fuel).toBe(59);
  });

  it('an answer that cannot be read changes nothing in the cache and still marks the module stale', async () => {
    const client = cachedClient();
    bindTransportClient(client);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    transportOutbox[KIND_TRIP_CREATE].onDone?.(entry(), { trip: 'none', current_fuel: 'x' });
    expect(monthIn(client, MONTH).trips.map((trip) => trip.id)).toEqual([501, 502]);
    expect(monthIn(client, MONTH).current_fuel).toBe(642);
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
  });

  it('marks the months and the report stale, and nothing else: not the settings, Home or the Inbox', async () => {
    const client = cachedClient();
    bindTransportClient(client);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    transportOutbox[KIND_REFUEL_CREATE].onDone?.(
      entry({ kind: KIND_REFUEL_CREATE, body: { date: '2026-11-22', requested_amount: 1, actual_amount: 1 } }),
      { refuel: rawRefuel({ id: 800, date: '2026-11-22', requested_amount: 1, actual_amount: 1 }), current_fuel: 643 },
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    // Only the queries on screen are fetched again at once.
    const [firstCall] = invalidate.mock.calls;
    const filters = firstCall?.[0];
    expect(filters).toMatchObject({ refetchType: 'active' });
    // The filters say what is stale. Their predicate takes a whole query of the query library; a key is all it reads.
    const predicate = filters?.predicate as unknown as ((query: { queryKey: unknown[] }) => boolean) | undefined;
    if (!predicate) throw new Error('The invalidation carries no predicate, so nothing could be made stale.');
    const stale = (key: unknown[]) => predicate({ queryKey: key });
    expect(stale(['transport', 'month', MONTH])).toBe(true);
    expect(stale(['transport', 'month', PREVIOUS])).toBe(true);
    expect(stale(['transport', 'report', MONTH])).toBe(true);
    expect(stale(['transport', 'settings'])).toBe(false);
    expect(stale(['home', 'summary'])).toBe(false);
    expect(stale(['notification', 'counts'])).toBe(false);
  });
});

describe('what the handlers do with a refusal', () => {
  it('keeps the sentence for the row, says it once, and marks the module stale', async () => {
    const client = cachedClient();
    bindTransportClient(client);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const sentence = 'Cannot add 800L. Current balance is 100L, only 600L of space available in the 700L tank.';
    transportOutbox[KIND_REFUEL_CREATE].onRejected?.(
      entry({ id: 'e-5', kind: KIND_REFUEL_CREATE, state: 'dead', body: { date: '2026-11-22', requested_amount: 800, actual_amount: 800 } }),
      { status: 422, code: 'validation_failed', message: sentence },
    );
    expect(refusalFor('e-5')).toBe(sentence);
    await waitFor(() => expect(stored('e-5')).resolves.toBe(sentence));
    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith({ message: sentence, tone: 'danger' });
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    // The cache never held the refuel: there is nothing to roll back.
    expect(monthIn(client, MONTH).refuels.map((refuel) => refuel.id)).toEqual([77]);
  });

  it('says that a month is locked in the server\'s words when a queued trip meets a locked month', () => {
    bindTransportClient(cachedClient());
    transportOutbox[KIND_TRIP_CREATE].onRejected?.(entry({ id: 'e-6', state: 'dead' as OutboxState }), {
      status: 409,
      code: 'conflict',
      reason: 'month_locked',
      message: 'Cannot add trip to a locked month',
    });
    expect(mockToast).toHaveBeenCalledWith({ message: 'Cannot add trip to a locked month', tone: 'danger' });
    expect(refusalFor('e-6')).toBe('Cannot add trip to a locked month');
  });

  it('works with no screen bound (after a restart): the sentence is kept and said, and nothing is thrown', () => {
    expect(() =>
      transportOutbox[KIND_TRIP_CREATE].onRejected?.(entry({ id: 'e-2', state: 'dead' }), { status: 422, code: 'validation_failed', message: 'Nope' }),
    ).not.toThrow();
    expect(refusalFor('e-2')).toBe('Nope');
    expect(() => transportOutbox[KIND_TRIP_CREATE].onDone?.(entry(), { trip: rawTrip({ id: 3 }), current_fuel: 1 })).not.toThrow();
  });
});
