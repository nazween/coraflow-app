/**
 * The offline side of the boat log: the two writes that are logged at the jetty, where the signal drops, go through the outbox.
 *
 *   trip.create      POST /transport/trips     (kind of the manifest, handler `tripHandler`)
 *   refuel.create    POST /transport/refuels   (handler `refuelHandler`)
 *
 * How a queued trip or refuel is shown:
 *
 *   1. It is saved in the outbox, which sends it with its own id as the Idempotency-Key: a lost answer never adds a second trip,
 *      however many times the phone tries. With no connection it waits on the phone, and its row says "Waiting to send".
 *   2. Nothing is written into the query cache before the server answers. The row the person sees IS the outbox entry, laid over the
 *      server's list by the screen (`queuedTrips`, `queuedRefuels`), so a refetch, a change notice or a restart can never wipe it,
 *      and there is nothing to roll back.
 *   3. When the server answers, the trip or refuel it stored (with ITS engine hours and cost: the server owns the arithmetic) and
 *      the balance of the month are put into the cached month at once, so the waiting row becomes the server's row without a blink,
 *      and the months and the report are marked stale so every open screen ends up with what the server holds.
 *   4. When the server refuses for good (a 422 with the website's own sentence, a 409 `month_locked`, a 403), the entry is `dead`,
 *      the sentence is kept here and in the store (`transport.refusal.<entry id>`, the person's own, cleared when they sign out), the
 *      row says "Not sent" with that sentence, and the person can fix it and send it again or throw it away. The sentence is also
 *      said once, as a toast, for the case that the person has moved on.
 *
 * Edits, deletes, the month close and unlock, and the settings are online only: they are plain calls of `api.ts`, behind confirm()
 * where they destroy or close something.
 *
 * The handlers know no screen. They use the query client of the last screen that bound one (`bindTransportClient`). After a restart
 * that has not mounted a screen yet, an answer changes nothing on screen and the next read corrects it.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getOutbox, useOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { kv, registerWipeHook } from '@/lib/storage';
import { confirm, toast } from '@/ui';

import { KIND_REFUEL_CREATE, KIND_TRIP_CREATE, TRANSPORT_MODULE, refuelCreateEntry, tripCreateEntry } from './api';
import { afterWriteKeys, transportKeys } from './keys';
import {
  parseQueuedRefuel,
  parseQueuedTrip,
  parseRefuelAnswer,
  parseTripAnswer,
  type NewRefuelBody,
  type NewTripBody,
  type TransportMonth,
  type Trip,
  type TripFormValues,
} from './schemas';

export { KIND_REFUEL_CREATE, KIND_TRIP_CREATE };

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";
export const TRIP_ADDED_MESSAGE = 'Trip added';
export const REFUEL_ADDED_MESSAGE = 'Refuel added';
export const REFUSED_FALLBACK = 'The server did not accept this.';

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers write into. Screens call it as they mount (`useBindTransportClient`). */
export function bindTransportClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindTransportClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindTransportClient(client);
  }, [client]);
  return client;
}

// ---------------------------------------------------------------------------------------------------------
// The sentences of refused rows
// ---------------------------------------------------------------------------------------------------------

/**
 * The server's sentence for each refused entry, by entry id. A copy of each is in the store under `transport.refusal.<entry id>`,
 * so the sentence is still there after a restart.
 */
const refusals = new Map<string, string>();
/** The refused entries whose stored sentence was read in this session, or is being read: each is read once, until forgotten. */
const readBack = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

const refusalKey = (entryId: string) => `transport.refusal.${entryId}`;

function changed(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The sentence the server gave for a refused entry, or null while it is not known (none was given, or it has not been read back yet). */
export function refusalFor(entryId: string): string | null {
  return refusals.get(entryId) ?? null;
}

/** Reads a refused row's sentence back from the store when it is not in memory, which is the case after a restart. */
function readSentenceBack(entryId: string): void {
  if (refusals.has(entryId) || readBack.has(entryId)) return;
  readBack.add(entryId);
  kv.get<string>(refusalKey(entryId)).then(
    (stored) => {
      // Forgotten, or the person signed out, while the store was being read: nothing comes back.
      if (!readBack.has(entryId) || typeof stored !== 'string' || stored === '') return;
      refusals.set(entryId, stored);
      changed();
    },
    () => undefined,
  );
}

/**
 * Keeps a screen in step with the sentences of the refused rows it shows (`refusalFor`): it is drawn again when one arrives or is
 * forgotten, and the sentences of refused rows that are not in memory are read back from the store.
 */
export function useRefusals(rows: readonly { entry: Pick<OutboxEntry, 'id'>; refused: boolean }[]): void {
  useSyncExternalStore(subscribe, () => version, () => version);
  const refused = rows.filter((row) => row.refused).map((row) => row.entry.id).join('\n');
  useEffect(() => {
    if (refused !== '') for (const entryId of refused.split('\n')) readSentenceBack(entryId);
  }, [refused]);
}

/** Forgets everything the handlers hold. For the tests. */
export function resetTransportOutbox(): void {
  refusals.clear();
  readBack.clear();
  boundClient = null;
  changed();
}

// What one person queued must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('transport.outbox', () => {
  refusals.clear();
  readBack.clear();
  changed();
});

/** Forgets a refused row's sentence, in memory and in the store. */
function forget(entryId: string): void {
  refusals.delete(entryId);
  readBack.delete(entryId);
  changed();
  kv.remove(refusalKey(entryId)).catch(() => undefined);
}

function usable(message: unknown): string | null {
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/** The sentence for a refused trip or refuel: the website's own (a 422, a 409 or a 403 carries it as `message`), or words made from the status. */
export function refusalSentence(error: OutboxError): string {
  const message = usable(error.message);
  if (message) return message;
  const field = Object.values(error.fields ?? {})
    .flat()
    .find((item) => usable(item) !== null);
  if (field) return field.trim();
  if (error.status === 403) return "You can't save this to the boat log.";
  if (error.status === 404) return "We can't find that trip or refuel. It may have been removed.";
  return REFUSED_FALLBACK;
}

// ---------------------------------------------------------------------------------------------------------
// Taking an answer into the cache
// ---------------------------------------------------------------------------------------------------------

type CachedMonth = { data: TransportMonth; meta?: unknown };

/** The server's order of a month: by date, then by departure, oldest first. */
function byDateTime(a: Trip, b: Trip): number {
  return a.date.localeCompare(b.date) || a.departure.localeCompare(b.departure);
}

/** Puts the trip the server stored, and the balance it answered, into every cached copy of the trip's month. */
export function mergeTripAnswer(client: QueryClient, data: unknown): boolean {
  const answer = parseTripAnswer(data);
  if (!answer) return false;
  const month = answer.trip.date.slice(0, 7);
  client.setQueriesData<CachedMonth>({ queryKey: transportKeys.month(month) }, (page) => {
    if (!page) return page;
    const { trips, totals } = page.data;
    const known = trips.some((trip) => trip.id === answer.trip.id);
    const before = known ? (trips.find((trip) => trip.id === answer.trip.id) as Trip) : null;
    const sum = (value: number, old: number | undefined) => Math.round((value - (old ?? 0)) * 100) / 100;
    return {
      ...page,
      data: {
        ...page.data,
        trips: [...trips.filter((trip) => trip.id !== answer.trip.id), answer.trip].sort(byDateTime),
        current_fuel: answer.current_fuel,
        available_months: page.data.available_months.includes(month) ? page.data.available_months : [...page.data.available_months, month].sort(),
        totals: {
          trips: totals.trips + (known ? 0 : 1),
          fuel: totals.fuel + sum(answer.trip.fuel_liters, before?.fuel_liters),
          cost: totals.cost + sum(answer.trip.fuel_cost, before?.fuel_cost),
          guests: totals.guests + sum(answer.trip.guests, before?.guests),
          staff: totals.staff + sum(answer.trip.staff, before?.staff),
          refueled: totals.refueled,
        },
      },
    };
  });
  return true;
}

/** Puts the refuel the server stored, and the balance it answered, into every cached copy of the refuel's month. */
export function mergeRefuelAnswer(client: QueryClient, data: unknown): boolean {
  const answer = parseRefuelAnswer(data);
  if (!answer) return false;
  const month = answer.refuel.date.slice(0, 7);
  client.setQueriesData<CachedMonth>({ queryKey: transportKeys.month(month) }, (page) => {
    if (!page) return page;
    const { refuels, totals } = page.data;
    const before = refuels.find((refuel) => refuel.id === answer.refuel.id);
    return {
      ...page,
      data: {
        ...page.data,
        refuels: [...refuels.filter((refuel) => refuel.id !== answer.refuel.id), answer.refuel].sort((a, b) => a.date.localeCompare(b.date)),
        current_fuel: answer.current_fuel,
        totals: {
          ...totals,
          refueled: Math.round((totals.refueled + answer.refuel.actual_amount - (before?.actual_amount ?? 0)) * 100) / 100,
        },
      },
    };
  });
  return true;
}

/** Takes a deleted trip out of every cached copy of its month, and out of the totals. The balance is read again (`refresh`). */
export function dropTrip(client: QueryClient, trip: Pick<Trip, 'id' | 'date' | 'fuel_liters' | 'fuel_cost' | 'guests' | 'staff'>): void {
  const month = trip.date.slice(0, 7);
  client.setQueriesData<CachedMonth>({ queryKey: transportKeys.month(month) }, (page) => {
    if (!page) return page;
    const known = page.data.trips.some((item) => item.id === trip.id);
    if (!known) return page;
    const round = (value: number) => Math.round(value * 100) / 100;
    const { totals } = page.data;
    return {
      ...page,
      data: {
        ...page.data,
        trips: page.data.trips.filter((item) => item.id !== trip.id),
        totals: {
          trips: totals.trips - 1,
          fuel: round(totals.fuel - trip.fuel_liters),
          cost: round(totals.cost - trip.fuel_cost),
          guests: totals.guests - trip.guests,
          staff: totals.staff - trip.staff,
          refueled: totals.refueled,
        },
      },
    };
  });
}

/** Marks the months and the report stale. Only the queries on screen are fetched again at once. */
function refresh(client: QueryClient | null): void {
  if (client) void invalidateForNotice(client, afterWriteKeys());
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

function handlerFor(take: (client: QueryClient, data: unknown) => boolean, added: string): OutboxHandler {
  return {
    onDone(entry, data) {
      forget(entry.id);
      if (boundClient) take(boundClient, data);
      toast({ message: added, tone: 'success' });
      refresh(boundClient);
    },
    onRejected(entry, error) {
      const sentence = refusalSentence(error);
      refusals.set(entry.id, sentence);
      readBack.add(entry.id);
      // Kept for after a restart. When the store cannot take it, the sentence lasts for this visit.
      kv.set(refusalKey(entry.id), sentence).catch(() => undefined);
      changed();
      toast({ message: sentence, tone: 'danger' });
      // The month may have moved on (locked since, refuelled elsewhere): look again so the list shows the truth next to the sentence.
      refresh(boundClient);
    },
  };
}

const tripHandler = handlerFor(mergeTripAnswer, TRIP_ADDED_MESSAGE);
const refuelHandler = handlerFor(mergeRefuelAnswer, REFUEL_ADDED_MESSAGE);

/** The manifest's `outbox` map: one handler per kind of change of the module. */
export const transportOutbox: Record<string, OutboxHandler> = {
  [KIND_TRIP_CREATE]: tripHandler,
  [KIND_REFUEL_CREATE]: refuelHandler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** Saves a new trip on the phone for sending. Answers the entry id, or null when it could not be saved (a toast says so). */
export async function queueTrip(client: QueryClient, body: NewTripBody): Promise<string | null> {
  bindTransportClient(client);
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  try {
    return await outbox.enqueue(tripCreateEntry(body));
  } catch {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** Saves a refuel on the phone for sending. Answers the entry id, or null when it could not be saved (a toast says so). */
export async function queueRefuel(client: QueryClient, body: NewRefuelBody): Promise<string | null> {
  bindTransportClient(client);
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  try {
    return await outbox.enqueue(refuelCreateEntry(body));
  } catch {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** Forgets a refused entry, after its Dismiss or after its values were sent again, and its sentence with it. */
export async function forgetEntry(entryId: string): Promise<void> {
  try {
    await getOutbox()?.dismiss(entryId);
  } catch {
    // The row stays; nothing was lost.
  }
  forget(entryId);
}

/**
 * Throws away a trip or refuel the server refused, after asking first: what was typed is lost for good. Answers whether it was
 * thrown away.
 */
export async function dismissRefused(entryId: string, what: 'trip' | 'refuel'): Promise<boolean> {
  const yes = await confirm({
    title: what === 'trip' ? 'Throw this trip away?' : 'Throw this refuel away?',
    message: 'What you entered will be lost.',
    confirmLabel: 'Throw away',
    destructive: true,
  });
  if (!yes) return false;
  await forgetEntry(entryId);
  return true;
}

// ---------------------------------------------------------------------------------------------------------
// Entries of this module, read back for the lists
// ---------------------------------------------------------------------------------------------------------

/** A trip of the outbox: its entry and the body that was queued. */
export interface QueuedTrip {
  entry: OutboxEntry;
  body: NewTripBody;
  /** Not sent yet: "Waiting to send". */
  waiting: boolean;
  /** Refused for good: the sentence is on the row, and the trip can be fixed and sent again. */
  refused: boolean;
}

export interface QueuedRefuel {
  entry: OutboxEntry;
  body: NewRefuelBody;
  waiting: boolean;
  refused: boolean;
}

/** Whether an entry of this module's list is a row the screen shows, and of which kind. */
function stateOf(entry: OutboxEntry, kind: string): Pick<QueuedTrip, 'waiting' | 'refused'> | null {
  if (entry.module !== TRANSPORT_MODULE || entry.kind !== kind) return null;
  if (entry.state === 'pending' || entry.state === 'sending') return { waiting: true, refused: false };
  if (entry.state === 'dead') return { waiting: false, refused: true };
  return null;
}

/** The queued trips of one month, oldest first: what the home lays over the server's trips. */
export function queuedTrips(entries: readonly OutboxEntry[], month: string): QueuedTrip[] {
  const rows: QueuedTrip[] = [];
  for (const entry of entries) {
    const state = stateOf(entry, KIND_TRIP_CREATE);
    if (!state) continue;
    const body = parseQueuedTrip(entry.body);
    if (!body || body.date.slice(0, 7) !== month) continue;
    rows.push({ entry, body, ...state });
  }
  return rows;
}

/** The queued refuels of one month, oldest first. */
export function queuedRefuels(entries: readonly OutboxEntry[], month: string): QueuedRefuel[] {
  const rows: QueuedRefuel[] = [];
  for (const entry of entries) {
    const state = stateOf(entry, KIND_REFUEL_CREATE);
    if (!state) continue;
    const body = parseQueuedRefuel(entry.body);
    if (!body || body.date.slice(0, 7) !== month) continue;
    rows.push({ entry, body, ...state });
  }
  return rows;
}

/** What the lists of one month need from the outbox, kept up to date while the screen is mounted. */
export function useQueuedRows(month: string): { trips: QueuedTrip[]; refuels: QueuedRefuel[]; loaded: boolean } {
  const view = useOutbox(TRANSPORT_MODULE);
  const entries = view.entries;
  const trips = useMemo(() => queuedTrips(entries, month), [entries, month]);
  const refuels = useMemo(() => queuedRefuels(entries, month), [entries, month]);
  useRefusals([...trips, ...refuels]);
  return { trips, refuels, loaded: view.loaded };
}

/** The queued trip with this entry id, whatever month it is for, or null (it is not one of this module's, or it is long gone). */
export function queuedTripById(entries: readonly OutboxEntry[], entryId: string): QueuedTrip | null {
  const entry = entries.find((item) => item.id === entryId);
  if (!entry) return null;
  const state = stateOf(entry, KIND_TRIP_CREATE);
  if (!state) return null;
  const body = parseQueuedTrip(entry.body);
  return body ? { entry, body, ...state } : null;
}

/** What a queued trip holds, as the form shows it: what was typed, and nothing for what was left empty. */
export function valuesOfQueuedTrip(body: NewTripBody): TripFormValues {
  const text = (value: number | undefined) => (value && value > 0 ? String(value) : '');
  return {
    date: body.date,
    route: body.route ?? '',
    departure: body.departure,
    arrival: body.arrival,
    fuel_liters: text(body.fuel_liters),
    rpm: text(body.rpm),
    guests: text(body.guests),
    staff: text(body.staff),
    department: body.department ?? '',
    remarks: body.remarks ?? '',
  };
}
