/**
 * Changes to the cached trips: the optimistic edit of a join or a leave that waits in the outbox, and putting things back when
 * the server refuses it.
 *
 * The cache holds the API envelope. A list is an infinite query (`{ pages: [{ data: Trip[], meta }], pageParams }`), a trip's
 * detail is `{ data: TripDetail, meta }`. Every function keeps those shapes and keeps a query's age, so a tap does not make a
 * list look freshly fetched. Part 2's lists (manage, history, security) live under the same root and hold the same rows, so they
 * follow too. Nothing here logs.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';

import { hasLeft, isFull } from './format';
import { TRIP_LIST_ROOT, tripDetailKey } from './keys';
import type { Trip, TripDetail, TripStaff } from './types';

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

/** The fields a join or a leave changes. A refusal puts exactly these back. */
export interface TripNumbers {
  joined: boolean;
  participants_count: number;
  seats_left: number;
  can: Trip['can'];
  /** The staff of the detail as it was; undefined when the trip's detail is not cached. */
  staff?: TripStaff[];
}

/** Applies `change` to every cached row with this id (every list, and the detail). Answers whether anything was found. */
function mapTrip(client: QueryClient, id: number, change: (trip: Trip) => Trip): boolean {
  let found = false;
  for (const query of client.getQueryCache().findAll({ queryKey: [...TRIP_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    let touched = false;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data) || !page.data.some((row) => row.id === id)) return page;
      found = true;
      touched = true;
      return { ...page, data: page.data.map((row) => (row.id === id ? change(row) : row)) };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
  const detail = client.getQueryCache().find({ queryKey: [...tripDetailKey(id)], exact: true });
  const data = detail?.state.data;
  if (detail && isDetailData(data)) {
    found = true;
    client.setQueryData(detail.queryKey, { ...data, data: change(data.data) as TripDetail }, { updatedAt: detail.state.dataUpdatedAt });
  }
  return found;
}

/** The trip as the cache shows it now (the detail first, then any list), or undefined when it is not cached. */
export function findTrip(client: QueryClient, id: number): Trip | undefined {
  const detail = client.getQueryData(tripDetailKey(id));
  if (isDetailData(detail)) return detail.data;
  for (const [, data] of client.getQueriesData({ queryKey: [...TRIP_LIST_ROOT] })) {
    if (!isListData(data)) continue;
    for (const page of data.pages) {
      const row = Array.isArray(page?.data) ? page.data.find((candidate) => candidate.id === id) : undefined;
      if (row) return row;
    }
  }
  return undefined;
}

/** What a join or leave is about to change, taken from the trip as it is now. */
export function numbersOf(client: QueryClient, trip: Trip): TripNumbers {
  const current = findTrip(client, trip.id) ?? trip;
  const detail = client.getQueryData(tripDetailKey(trip.id));
  return {
    joined: current.joined,
    participants_count: current.participants_count,
    seats_left: current.seats_left,
    can: { ...current.can },
    staff: isDetailData(detail) ? detail.data.staff : undefined,
  };
}

/**
 * Shows the trip as joined or left, at once: the person is counted or not, one seat goes or comes back, and the buttons follow.
 * `person` is who joined or left: they are added to (or taken off) the staff of the detail, so the preview shows them.
 */
export function applyMembership(client: QueryClient, id: number, joined: boolean, person: Person | null): void {
  mapTrip(client, id, (trip) => {
    if (trip.joined === joined) return trip;
    const count = Math.max(0, trip.participants_count + (joined ? 1 : -1));
    const seats = Math.max(0, trip.seats_left + (joined ? -1 : 1));
    const next: Trip = { ...trip, joined, participants_count: count, seats_left: seats };
    // The buttons: on the trip, Leave; off it, Join as long as it is open, has not left and has a seat.
    const joinable = next.status === 'open' && !hasLeft(next) && !isFull(next);
    next.can = { ...trip.can, join: !joined && joinable, leave: joined };
    const staff = (trip as Partial<TripDetail>).staff;
    if (person && Array.isArray(staff)) {
      const without = staff.filter((entry) => entry.person.staff_id !== person.staff_id);
      (next as TripDetail).staff = joined ? [...without, { person }] : without;
    }
    return next;
  });
}

/** Puts what a join or a leave changed back, exactly as it was. */
export function restoreNumbers(client: QueryClient, id: number, numbers: TripNumbers): void {
  mapTrip(client, id, (trip) => {
    const next: Trip = {
      ...trip,
      joined: numbers.joined,
      participants_count: numbers.participants_count,
      seats_left: numbers.seats_left,
      can: numbers.can,
    };
    if (numbers.staff !== undefined && Array.isArray((trip as Partial<TripDetail>).staff)) (next as TripDetail).staff = numbers.staff;
    return next;
  });
}

/**
 * Writes the trip the server answered over its row in every list and into its detail (the people of the detail are kept: the
 * answer of a join is the trip without them, and the detail is asked again right after).
 */
export function putTrip(client: QueryClient, trip: Trip): void {
  // A manager's link is sent only in some answers: an answer without one leaves the one we had.
  mapTrip(client, trip.id, (current) => ({ ...current, ...trip }));
}
