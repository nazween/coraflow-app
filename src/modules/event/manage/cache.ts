/**
 * Changes to the cached events for part 2: the optimistic edit of a create, a change, a delete or a new number of places that
 * waits in the outbox, and putting things back when the server refuses it.
 *
 * The cache holds the API envelope. A list is an infinite query (`{ pages: [{ data: EventItem[], meta }], pageParams }`) and an
 * event's detail is `{ data: EventDetail, meta }`. Every function keeps those shapes and keeps a query's age, so a tap does not
 * make a list look freshly fetched. Part 1's `cache.ts` does the same for joining and leaving; these functions write whole
 * events (and take rows away), which it does not. Nothing here logs, and nothing keeps a name beyond the cache itself.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';

import { findEvent } from '../cache';
import { eventDetailKey } from '../keys';
import type { EventDetail, EventItem } from '../types';
import { listRoot } from './keys';
import type { CreateEventBody, UpdateEventBody } from './types';

export { findEvent };

interface ListPage {
  data: EventItem[];
  meta?: Record<string, unknown>;
}
interface ListData {
  pages: ListPage[];
  pageParams?: unknown[];
}
interface DetailData {
  data: EventDetail;
  meta?: Record<string, unknown>;
}

function isObject(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null;
}

function isListData(data: unknown): data is ListData {
  return isObject(data) && Array.isArray(data.pages);
}

function isDetailData(data: unknown): data is DetailData {
  return isObject(data) && isObject(data.data) && !Array.isArray(data.data);
}

/** The scope a list's key stands for (`['event', 'list', {scope}]`), or null. */
function scopeOf(queryKey: readonly unknown[]): string | null {
  const filters = queryKey[2];
  return isObject(filters) && typeof filters.scope === 'string' ? filters.scope : null;
}

/** A row where one event stands in for another: the manager's link goes when the new one has none. */
function withoutLink(event: EventItem): EventItem {
  const copy = { ...event };
  delete copy.public_url;
  return copy;
}

/** An event as one row of a list: no teams and no activity, which belong to the detail. */
function asRow(event: EventItem | EventDetail): EventItem {
  const copy: EventItem & { teams?: unknown; activity?: unknown } = { ...event };
  delete copy.teams;
  delete copy.activity;
  return copy;
}

/**
 * Applies `change` to the rows of every cached list (or of the lists of one `scope`): it gets the rows of one page and answers
 * the rows to keep, or the same array when nothing changed. Queries it changes are written back with their age.
 */
function mapLists(client: QueryClient, change: (rows: EventItem[], page: number, scope: string | null) => EventItem[], scope?: string): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...listRoot] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    const queryScope = scopeOf(query.queryKey);
    if (scope !== undefined && queryScope !== scope) continue;
    let touched = false;
    const pages = data.pages.map((page, index) => {
      if (!page || !Array.isArray(page.data)) return page;
      const rows = change(page.data, index, queryScope);
      if (rows === page.data) return page;
      touched = true;
      return { ...page, data: rows };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
}

// ---------------------------------------------------------------------------------------------------------
// Whole events
// ---------------------------------------------------------------------------------------------------------

/**
 * Writes an event over every cached copy of it: its row in every list, and its detail (which keeps its teams and its activity
 * unless the new event brings its own). This is the one call for an optimistic change, for putting a refused change back, and
 * for the server's own answer. Unlike part 1's `putEvent`, a manager's link that the new event does not have is taken away
 * (a Private event has none).
 */
export function replaceEvent(client: QueryClient, event: EventItem | EventDetail): void {
  const row = asRow(event);
  mapLists(client, (rows) =>
    rows.some((candidate) => candidate.id === event.id) ? rows.map((candidate) => (candidate.id === event.id ? { ...withoutLink(candidate), ...row } : candidate)) : rows,
  );
  const detail = client.getQueryCache().find({ queryKey: [...eventDetailKey(event.id)], exact: true });
  const data = detail?.state.data;
  if (detail && isDetailData(data)) {
    client.setQueryData(detail.queryKey, { ...data, data: { ...withoutLink(data.data), ...event } as EventDetail }, { updatedAt: detail.state.dataUpdatedAt });
  }
}

/** Makes the detail of an event when none is cached, so a new event opens at once. A cached one is left alone. */
export function seedDetail(client: QueryClient, event: EventDetail): void {
  const cached = client.getQueryCache().find({ queryKey: [...eventDetailKey(event.id)], exact: true });
  if (!cached || cached.state.data === undefined) client.setQueryData(eventDetailKey(event.id), { data: event, meta: {} });
}

// ---------------------------------------------------------------------------------------------------------
// Taking an event away, and bringing it back
// ---------------------------------------------------------------------------------------------------------

/** A row taken out of a list, with where it was, so a refused delete can put it back. */
export interface RemovedRow {
  queryKey: readonly unknown[];
  page: number;
  index: number;
  event: EventItem;
}

/** Takes the event out of every cached list. The detail is left as it is: the screen that shows it is leaving. */
export function removeEvent(client: QueryClient, id: number): RemovedRow[] {
  const removed: RemovedRow[] = [];
  for (const query of client.getQueryCache().findAll({ queryKey: [...listRoot] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    let touched = false;
    const pages = data.pages.map((page, pageIndex) => {
      if (!page || !Array.isArray(page.data)) return page;
      const index = page.data.findIndex((row) => row.id === id);
      if (index < 0) return page;
      touched = true;
      removed.push({ queryKey: query.queryKey, page: pageIndex, index, event: page.data[index] });
      return { ...page, data: page.data.filter((row) => row.id !== id) };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
  return removed;
}

/** Puts rows taken out by `removeEvent` back where they were. A list that is gone, or that already holds the event, is skipped. */
export function restoreRows(client: QueryClient, rows: readonly RemovedRow[]): void {
  for (const removed of rows) {
    const query = client.getQueryCache().find({ queryKey: [...removed.queryKey], exact: true });
    const data = query?.state.data;
    if (!query || !isListData(data)) continue;
    const pageIndex = Math.min(removed.page, data.pages.length - 1);
    const page = data.pages[pageIndex];
    if (!page || !Array.isArray(page.data)) continue;
    if (data.pages.some((candidate) => Array.isArray(candidate?.data) && candidate.data.some((row) => row.id === removed.event.id))) continue;
    const index = Math.min(removed.index, page.data.length);
    const next = [...page.data.slice(0, index), removed.event, ...page.data.slice(index)];
    const pages = data.pages.map((candidate, position) => (position === pageIndex ? { ...candidate, data: next } : candidate));
    client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
}

// ---------------------------------------------------------------------------------------------------------
// A new event that the server has not heard of yet
// ---------------------------------------------------------------------------------------------------------

/** The lowest id in any cached list (0 when there are none): a temporary row goes below it. */
export function lowestCachedId(client: QueryClient): number {
  let lowest = 0;
  for (const [, data] of client.getQueriesData({ queryKey: [...listRoot] })) {
    if (!isListData(data)) continue;
    for (const page of data.pages) {
      if (Array.isArray(page?.data)) for (const row of page.data) lowest = Math.min(lowest, row.id);
    }
  }
  return lowest;
}

/** The rows a new event is shown in until the server answers: the manage lists, and only those. */
export function insertTemporary(client: QueryClient, event: EventItem): void {
  mapLists(
    client,
    (rows, page) => (page === 0 && !rows.some((row) => row.id === event.id) ? [event, ...rows] : rows),
    'manage',
  );
}

/** Takes one temporary row out of every list. */
export function removeTemporary(client: QueryClient, tempId: number): void {
  mapLists(client, (rows) => (rows.some((row) => row.id === tempId) ? rows.filter((row) => row.id !== tempId) : rows));
}

/**
 * The server's answer to a create: the temporary row becomes the real event, in place. A list that already holds the real event
 * (it was read again meanwhile) just loses the temporary row.
 */
export function replaceTemporary(client: QueryClient, tempId: number, event: EventItem | EventDetail): void {
  const row = asRow(event);
  mapLists(client, (rows) => {
    if (!rows.some((candidate) => candidate.id === tempId)) return rows;
    if (rows.some((candidate) => candidate.id === event.id)) return rows.filter((candidate) => candidate.id !== tempId);
    return rows.map((candidate) => (candidate.id === tempId ? row : candidate));
  });
}

/**
 * Takes out the temporary row of a create that was saved before the app restarted (the outbox kept the write, the phone forgot
 * which row it made): in each list, the first row with a temporary id that has the body's name and start.
 */
export function removeTemporaryLike(client: QueryClient, body: Pick<CreateEventBody, 'name' | 'starts_at'>): void {
  mapLists(client, (rows) => {
    const index = rows.findIndex((row) => row.id < 0 && row.name === body.name && row.starts_at === body.starts_at);
    return index < 0 ? rows : rows.filter((_, position) => position !== index);
  });
}

/** How many people a create puts on its teams at once: every leader, and the members when the creator sets them. */
function placedBy(body: CreateEventBody): number {
  if (body.mode !== 'team') return 0;
  return (body.teams ?? []).reduce((sum, team) => sum + (team.leader_staff_id ? 1 : 0) + (body.team_join_mode === 'prefill' ? (team.member_staff_ids?.length ?? 0) : 0), 0);
}

/** The event a create stands in with until the server answers: open, with nobody to act on it, made by this person. */
export function temporaryEvent(id: number, body: CreateEventBody, person: Person | null): EventItem {
  const team = body.mode === 'team';
  const placed = placedBy(body);
  return {
    id,
    name: body.name,
    type: body.type ?? null,
    description: body.description ?? null,
    starts_at: body.starts_at,
    ends_at: body.ends_at ?? null,
    location: body.location ?? null,
    mode: body.mode,
    max_participants: body.max_participants,
    participants_count: placed,
    seats_left: Math.max(0, body.max_participants - placed),
    status: 'open',
    visibility: body.visibility,
    created_by: person,
    team: team
      ? { count: body.team_count ?? 0, players_per_team: body.players_per_team ?? 0, join_mode: body.team_join_mode ?? 'join_later' }
      : null,
    joined: false,
    my_team_id: null,
    can: { join: false, leave: false, manage: false, broadcast: false, delete: false },
  };
}

// ---------------------------------------------------------------------------------------------------------
// A change, as the screens show it before the server has said yes
// ---------------------------------------------------------------------------------------------------------

/** The event as a change would leave it. A Private event has no link. Places that are fewer or more change the places left. */
export function eventWithBody(event: EventItem, body: UpdateEventBody): EventItem {
  let next: EventItem = { ...event };
  if (body.name !== undefined) next.name = body.name;
  if (body.type !== undefined) next.type = body.type;
  if (body.description !== undefined) next.description = body.description;
  if (body.starts_at !== undefined) next.starts_at = body.starts_at;
  if (body.ends_at !== undefined) next.ends_at = body.ends_at;
  if (body.location !== undefined) next.location = body.location === '' ? null : body.location;
  if (body.visibility !== undefined) {
    next.visibility = body.visibility;
    if (body.visibility === 'Private') next = withoutLink(next);
  }
  if (body.max_participants !== undefined) next = eventWithPlaces(next, body.max_participants);
  return next;
}

/** The event with a new number of places: the places left follow, never below zero. */
export function eventWithPlaces(event: EventItem, places: number): EventItem {
  return { ...event, max_participants: places, seats_left: Math.max(0, places - event.participants_count) };
}
