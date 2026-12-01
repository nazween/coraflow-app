/**
 * Changes to the cached trips for the writes of part 2: the optimistic edit while a write waits in the outbox, the snapshot a
 * refusal puts back, and writing the server's answer into every list and into the detail.
 *
 * The cache holds the API envelope (see part 1's `cache.ts`): a list is an infinite query (`{ pages: [{ data: Trip[], meta }] }`),
 * a trip's detail is `{ data: TripDetail, meta }`. Every function keeps those shapes and keeps a query's age, so a tap does not
 * make a list look freshly fetched. Part 1's lists and part 2's (manage, history, security) live under one root and hold the same
 * rows, so each change reaches all of them. Nothing here logs.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';

import { TRIP_LIST_ROOT, tripDetailKey } from '../keys';
import { putTrip } from '../cache';
import type { Trip, TripDetail, TripGuest } from '../types';

interface ListPage {
  data: Trip[];
  meta?: Record<string, unknown>;
}
interface ListData {
  pages: ListPage[];
  pageParams?: unknown[];
}
interface DetailData {
  data: TripDetail;
  meta?: Record<string, unknown>;
}

function isListData(data: unknown): data is ListData {
  return typeof data === 'object' && data !== null && Array.isArray((data as ListData).pages);
}

function isDetailData(data: unknown): data is DetailData {
  return typeof data === 'object' && data !== null && typeof (data as DetailData).data === 'object' && (data as DetailData).data !== null;
}

/** A copy of the cached queries a trip appears in, to put back when the server refuses a change. */
export interface Snapshot {
  id: number;
  queries: { key: QueryKey; data: unknown; updatedAt: number }[];
}

/** Every cached list that holds this trip, and its detail. */
function touchedQueries(client: QueryClient, id: number): { key: QueryKey; data: unknown; updatedAt: number }[] {
  const found: { key: QueryKey; data: unknown; updatedAt: number }[] = [];
  for (const query of client.getQueryCache().findAll({ queryKey: [...TRIP_LIST_ROOT] })) {
    const data = query.state.data;
    if (isListData(data) && data.pages.some((page) => Array.isArray(page?.data) && page.data.some((row) => row.id === id))) {
      found.push({ key: query.queryKey, data, updatedAt: query.state.dataUpdatedAt });
    }
  }
  const detail = client.getQueryCache().find({ queryKey: [...tripDetailKey(id)], exact: true });
  if (detail && detail.state.data !== undefined) found.push({ key: detail.queryKey, data: detail.state.data, updatedAt: detail.state.dataUpdatedAt });
  return found;
}

/** Keeps the cached copies of a trip, so a refusal can put it back exactly as it was. */
export function capture(client: QueryClient, id: number): Snapshot {
  return { id, queries: touchedQueries(client, id) };
}

/** Puts a snapshot back (every query it holds), keeping the age each one had. */
export function restore(client: QueryClient, snapshot: Snapshot): void {
  for (const entry of snapshot.queries) client.setQueryData(entry.key, entry.data, { updatedAt: entry.updatedAt });
}

/** Applies `change` to every cached row with this id (every list, and the detail). */
function mapRows(client: QueryClient, id: number, change: (trip: Trip) => Trip): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...TRIP_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    let touched = false;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data) || !page.data.some((row) => row.id === id)) return page;
      touched = true;
      return { ...page, data: page.data.map((row) => (row.id === id ? change(row) : row)) };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
  const detail = client.getQueryCache().find({ queryKey: [...tripDetailKey(id)], exact: true });
  const data = detail?.state.data;
  if (detail && isDetailData(data)) {
    client.setQueryData(detail.queryKey, { ...data, data: change(data.data) as TripDetail }, { updatedAt: detail.state.dataUpdatedAt });
  }
}

/** The trip's detail as the cache has it, or undefined. */
export function cachedDetail(client: QueryClient, id: number): TripDetail | undefined {
  const data = client.getQueryData(tripDetailKey(id));
  return isDetailData(data) ? data.data : undefined;
}

// ---------------------------------------------------------------------------------------------------------
// The trip itself
// ---------------------------------------------------------------------------------------------------------

/** The fields an edit changes in a row. */
export type TripPatch = Partial<Pick<Trip, 'name' | 'departure_at' | 'return_at' | 'location' | 'max_participants' | 'status' | 'visibility'>>;

/** Shows an edit at once in every list and in the detail. The seats left follow the places (never below zero). */
export function patchTrip(client: QueryClient, id: number, patch: TripPatch): void {
  mapRows(client, id, (trip) => {
    const next: Trip = { ...trip, ...patch };
    if (patch.max_participants !== undefined) next.seats_left = Math.max(0, patch.max_participants - trip.participants_count);
    return next;
  });
}

/** Takes a deleted trip out of every list and drops its detail (and the people, roll call and other reads under it). */
export function removeTrip(client: QueryClient, id: number): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...TRIP_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    let touched = false;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data) || !page.data.some((row) => row.id === id)) return page;
      touched = true;
      return { ...page, data: page.data.filter((row) => row.id !== id) };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
  client.removeQueries({ queryKey: [...tripDetailKey(id)] });
}

/** Marks the trip as left or back. */
export function markFlag(client: QueryClient, id: number, flag: 'departed' | 'returned'): void {
  mapRows(client, id, (trip) => ({ ...trip, [flag]: true }));
}

/**
 * Writes the trip the server answered, with its people, over its row in every list (without the people: a list row has none)
 * and into its detail.
 */
export function putDetail(client: QueryClient, detail: TripDetail): void {
  const { staff: _staff, third_party: _guests, activity: _activity, ...row } = detail;
  // The rows of the lists and the row part of a cached detail.
  putTrip(client, row);
  const previous = client.getQueryData(tripDetailKey(detail.id));
  const meta = isDetailData(previous) ? (previous.meta ?? {}) : {};
  client.setQueryData(tripDetailKey(detail.id), { data: detail, meta });
}

// ---------------------------------------------------------------------------------------------------------
// The people
// ---------------------------------------------------------------------------------------------------------

interface PeopleChange {
  /** How many people the change adds (or, negative, takes away): the count and the seats follow it. */
  delta: number;
  staff?: (list: TripDetail['staff']) => TripDetail['staff'];
  guests?: (list: TripDetail['third_party']) => TripDetail['third_party'];
}

function changePeople(client: QueryClient, id: number, change: PeopleChange): void {
  mapRows(client, id, (trip) => {
    const next: Trip = {
      ...trip,
      participants_count: Math.max(0, trip.participants_count + change.delta),
      seats_left: Math.max(0, trip.seats_left - change.delta),
    };
    const detail = trip as Partial<TripDetail>;
    if (Array.isArray(detail.staff) && change.staff) (next as TripDetail).staff = change.staff(detail.staff);
    if (Array.isArray(detail.third_party) && change.guests) (next as TripDetail).third_party = change.guests(detail.third_party);
    return next;
  });
}

/** Whether a person is on the trip's cached detail. */
export function hasStaff(client: QueryClient, id: number, staffId: string): boolean {
  return cachedDetail(client, id)?.staff.some((entry) => entry.person.staff_id === staffId) === true;
}

/** Adds a member of staff to the trip on screen. Nothing changes when they are on it already. */
export function addStaff(client: QueryClient, id: number, person: Person): void {
  if (hasStaff(client, id, person.staff_id)) return;
  changePeople(client, id, { delta: 1, staff: (list) => [...list, { person }] });
}

/** Takes a member of staff off the trip on screen. */
export function removeStaff(client: QueryClient, id: number, staffId: string): void {
  if (!hasStaff(client, id, staffId)) return;
  changePeople(client, id, { delta: -1, staff: (list) => list.filter((entry) => entry.person.staff_id !== staffId) });
}

/** Adds a guest to the trip on screen. */
export function addGuest(client: QueryClient, id: number, guest: TripGuest): void {
  changePeople(client, id, { delta: 1, guests: (list) => [...list, guest] });
}

/** Takes a guest off the trip on screen. */
export function removeGuest(client: QueryClient, id: number, guestId: number): void {
  const present = cachedDetail(client, id)?.third_party.some((guest) => guest.id === guestId) === true;
  if (!present) return;
  changePeople(client, id, { delta: -1, guests: (list) => list.filter((guest) => guest.id !== guestId) });
}
