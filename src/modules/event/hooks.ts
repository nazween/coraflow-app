/**
 * The hooks the event screens share: one event, its teams and its people, what is still waiting in the outbox, going back and
 * forth between the screens, and the Join, Leave and Choose-a-team actions.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import type { Person } from '@/features/workflow';
import { useMe } from '@/lib/auth';
import { useOutbox } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';
import { confirm } from '@/ui';

import { JOIN_KIND, LEAVE_KIND, TEAM_JOIN_KIND, fetchEvent, fetchParticipants, fetchTeams } from './api';
import { findEvent } from './cache';
import { eventDetailKey, participantsKey, teamsKey } from './keys';
import { eventIdOf, requestMembership, requestTeamJoin, useBindEventClient } from './outbox';
import type { EventDetail, EventItem, EventTeam, PendingChange } from './types';

/** Where "back" goes when there is nothing to go back to (a screen opened from a push or a link). */
export const EVENT_HOME = '/m/event';
export const HISTORY_ROUTE = '/m/event/history';

/** The routes of one event, and of its teams and people. Modules reach each other by route only, so the paths are plain text. */
export const eventRoute = (id: number | string): string => `/m/event/${id}`;
export const teamsRoute = (id: number | string): string => `/m/event/${id}/teams`;
export const participantsRoute = (id: number | string): string => `/m/event/${id}/participants`;

/** `router.push` for a route string. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to `fallback` when this screen was the first of its stack (a push or a link opened it). */
export function useGoBack(fallback: string = '/(tabs)/home') {
  const router = useRouter();
  return useCallback(() => {
    let canGoBack = false;
    try {
      canGoBack = router.canGoBack();
    } catch {
      canGoBack = false;
    }
    if (canGoBack) router.back();
    else router.replace(fallback as never);
  }, [router, fallback]);
}

/** A route parameter that is the id of an event: digits only. */
export function eventIdParam(param: string | string[] | undefined): number | null {
  const text = Array.isArray(param) ? param[0] : param;
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text)) return null;
  return Number(text);
}

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/** The server said 404, or the error is shaped like it. */
export function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}

/** The event with its teams. While it loads, the row of a list the person already saw stands in for it. */
export function useEvent(id: number | null) {
  const client = useQueryClient();
  const query = useApiQuery(eventDetailKey(id ?? 0), ({ signal }) => fetchEvent(id as number, signal), {
    enabled: id !== null,
    placeholderData: () => {
      const row = id === null ? undefined : findEvent(client, id);
      return row ? { data: { ...row } as EventDetail, meta: {} } : undefined;
    },
  });
  return { ...query, event: id === null ? undefined : query.data?.data, placeholder: query.isPlaceholderData };
}

/** The team cards of an event. */
export function useTeams(id: number | null) {
  const query = useApiQuery(teamsKey(id ?? 0), ({ signal }) => fetchTeams(id as number, signal), { enabled: id !== null });
  return { ...query, teams: query.data?.data as EventTeam[] | undefined };
}

/** Who is on an event. */
export function useParticipants(id: number | null) {
  const query = useApiQuery(participantsKey(id ?? 0), ({ signal }) => fetchParticipants(id as number, signal), { enabled: id !== null });
  return { ...query, participants: query.data?.data };
}

/**
 * The writes that are still on their way to the server, by event id. An event in this map is "waiting to send": the phone is
 * offline, or the write is being sent. Refused entries are not here (the person was told, and the entry is dropped).
 */
export function usePendingChanges(): ReadonlyMap<number, PendingChange> {
  const { entries } = useOutbox('event');
  return useMemo(() => {
    const pending = new Map<number, PendingChange>();
    for (const entry of entries) {
      if (entry.state !== 'pending' && entry.state !== 'sending') continue;
      const id = eventIdOf(entry);
      if (id === null) continue;
      if (entry.kind === JOIN_KIND) pending.set(id, 'join');
      else if (entry.kind === LEAVE_KIND) pending.set(id, 'leave');
      else if (entry.kind === TEAM_JOIN_KIND) pending.set(id, 'team_join');
    }
    return pending;
  }, [entries]);
}

/** The signed-in person as the people lists show one. */
export function useMyPerson(): Person | null {
  const me = useMe();
  return useMemo(
    () =>
      me
        ? {
            id: me.user.id,
            staff_id: me.user.staff_id,
            name: me.user.name,
            department: me.user.department,
            position: me.user.position,
            avatar_url: me.user.avatar_url,
          }
        : null,
    [me],
  );
}

export const LEAVE_TITLE = 'Leave this event?';
export const LEAVE_MESSAGE = 'Your place goes back to the group and someone else can take it.';

/**
 * The three actions of an event. `join` takes a place of an individual event, `joinTeam` takes a place on a team, and both change
 * the event at once and queue the write. `leave` asks first (a place is easy to lose to someone else) and then does the same.
 * All three do nothing while the previous one is still being saved, so a double tap is one write. Each answers the outbox
 * entry's id when the write was saved, and null when nothing was done (a second tap, a "Stay on the event", a phone that could
 * not save it).
 */
export function useMembership() {
  const client = useBindEventClient();
  const person = useMyPerson();
  const busy = useRef(false);

  const guarded = useCallback(async (run: () => Promise<string | null>): Promise<string | null> => {
    if (busy.current) return null;
    busy.current = true;
    try {
      return await run();
    } finally {
      busy.current = false;
    }
  }, []);

  const join = useCallback(
    (event: EventItem) => guarded(() => requestMembership({ client, event, joined: true, person })),
    [client, person, guarded],
  );

  const joinTeam = useCallback(
    (event: EventItem, team: Pick<EventTeam, 'id'>) => guarded(() => requestTeamJoin({ client, event, team, person })),
    [client, person, guarded],
  );

  const leave = useCallback(
    async (event: EventItem): Promise<string | null> => {
      if (busy.current) return null;
      const sure = await confirm({
        title: LEAVE_TITLE,
        message: LEAVE_MESSAGE,
        confirmLabel: 'Leave event',
        cancelLabel: 'Stay on the event',
        destructive: true,
      });
      if (!sure) return null;
      return guarded(() => requestMembership({ client, event, joined: false, person }));
    },
    [client, person, guarded],
  );

  return { join, joinTeam, leave };
}
