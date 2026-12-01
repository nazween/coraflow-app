/**
 * The hooks the trip screens share: one trip, its people, what is still waiting in the outbox, and the Join and Leave actions.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';
import { useMe } from '@/lib/auth';
import { useOutbox } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';
import { confirm } from '@/ui';

import { JOIN_KIND, LEAVE_KIND, fetchParticipants, fetchTrip, isTripId } from './api';
import { findTrip } from './cache';
import { participantsKey, tripDetailKey } from './keys';
import { requestMembership, tripIdOf, useBindTripClient } from './outbox';
import type { PendingChange, Trip, TripDetail } from './types';

/** The trip with the people on it. While it loads, the row of a list the person already saw stands in for it. */
export function useTrip(id: string | number) {
  const client = useQueryClient();
  const valid = isTripId(id);
  const numeric = typeof id === 'number' ? id : Number(id);
  const query = useApiQuery(tripDetailKey(id), ({ signal }) => fetchTrip(id, signal), {
    // An id that is not a trip id is never sent: the screen says "We can't find that trip" (`invalid`).
    enabled: valid,
    placeholderData: () => {
      const row = valid ? findTrip(client, numeric) : undefined;
      return row ? { data: { ...row, staff: [], third_party: [] } as TripDetail, meta: {} } : undefined;
    },
  });
  return { ...query, trip: valid ? query.data?.data : undefined, placeholder: query.isPlaceholderData, invalid: !valid };
}

/** The names on a trip: staff with their departments, and guests. */
export function useParticipants(id: string | number) {
  const valid = isTripId(id);
  const query = useApiQuery(participantsKey(id), ({ signal }) => fetchParticipants(id, signal), { enabled: valid });
  return { ...query, people: valid ? query.data?.data : undefined, invalid: !valid };
}

/**
 * The joins and leaves that are still on their way to the server, by trip id. A trip in this map is "waiting to send": the phone
 * is offline, or the write is being sent. Refused entries are not here (the person was told, and the entry is dropped).
 */
export function usePendingChanges(): ReadonlyMap<number, PendingChange> {
  const { entries } = useOutbox('trip');
  return useMemo(() => {
    const pending = new Map<number, PendingChange>();
    for (const entry of entries) {
      if (entry.state !== 'pending' && entry.state !== 'sending') continue;
      const id = tripIdOf(entry);
      if (id === null) continue;
      if (entry.kind === JOIN_KIND) pending.set(id, 'join');
      else if (entry.kind === LEAVE_KIND) pending.set(id, 'leave');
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

export const LEAVE_TITLE = 'Leave this trip?';
export const LEAVE_MESSAGE = 'Your place goes back to the group and someone else can take it.';

/**
 * How long after a join or a leave the button that took its place ignores a press. The Join button turns into the Leave button
 * under the finger, so a second tap of a double tap would land on "Leave this trip" and open its question.
 */
export const DOUBLE_TAP_MS = 600;

/**
 * The two actions of a trip. `join` changes the trip at once and queues the write. `leave` asks first (a place is easy to lose
 * to someone else) and then does the same. Both do nothing while the previous one is still being saved or asked, and for a
 * moment after one was made, so a double tap is one write.
 */
export function useMembership() {
  const client = useBindTripClient();
  const person = useMyPerson();
  const busy = useRef(false);
  const lastChange = useRef(0);

  const change = useCallback(
    async (trip: Trip, joined: boolean) => {
      busy.current = true;
      lastChange.current = Date.now();
      try {
        await requestMembership({ client, trip, joined, person });
      } finally {
        lastChange.current = Date.now();
        busy.current = false;
      }
    },
    [client, person],
  );

  const join = useCallback(
    async (trip: Trip) => {
      if (busy.current || Date.now() - lastChange.current < DOUBLE_TAP_MS) return;
      await change(trip, true);
    },
    [change],
  );

  const leave = useCallback(
    async (trip: Trip) => {
      if (busy.current || Date.now() - lastChange.current < DOUBLE_TAP_MS) return;
      busy.current = true;
      let sure = false;
      try {
        sure = await confirm({ title: LEAVE_TITLE, message: LEAVE_MESSAGE, confirmLabel: 'Leave trip', cancelLabel: 'Stay on the trip', destructive: true });
      } finally {
        busy.current = false;
      }
      if (!sure) return;
      await change(trip, false);
    },
    [change],
  );

  return { join, leave };
}
