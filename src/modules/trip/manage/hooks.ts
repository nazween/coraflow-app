/**
 * The hooks the screens of part 2 share: the roll call, the department choices, and what is still waiting in the outbox for one
 * trip.
 */
import { useMemo } from 'react';

import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useOutbox, type OutboxEntry } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';

import { isTripId } from '../api';
import {
  DEPARTED_KIND,
  PARTICIPANT_ADD_KIND,
  PARTICIPANT_REMOVE_KIND,
  RETURNED_KIND,
  ROLL_CALL_KIND,
  THIRD_PARTY_ADD_KIND,
  fetchDepartmentNames,
  fetchRollCall,
  tripIdOfPath,
} from './api';
import { departmentsKey, rollCallKey } from './keys';
import { marksOfBody, type MarkMap } from './schemas';
import type { RollMode } from './types';

/** Who was ticked at the gate, as the server has it. Not saved on the phone: it is names of people at a shared gate phone. */
export function useRollCall(id: string | number, enabled = true) {
  const valid = isTripId(id);
  const query = useApiQuery(rollCallKey(id), ({ signal }) => fetchRollCall(id, signal), { enabled: valid && enabled, persist: false });
  return { ...query, roll: valid ? query.data?.data : undefined, invalid: !valid };
}

/**
 * The departments a trip can be made for: the person's own, and, for those who may read the list (`department.manage`), every
 * department. There is no list for an ordinary head of department, so the form also takes a name typed in.
 */
export function useDepartmentChoices(): { own: string | null; names: string[]; loading: boolean } {
  const me = useMe();
  const canList = useCan('department.manage');
  const query = useApiQuery(departmentsKey, ({ signal }) => fetchDepartmentNames(signal), { enabled: canList, retry: false });
  const own = me?.user.department?.trim() ? me.user.department.trim() : null;
  const names = useMemo(() => {
    const list = [...(query.data?.data ?? [])];
    if (own !== null && !list.includes(own)) list.unshift(own);
    return list;
  }, [query.data, own]);
  return { own, names, loading: canList && query.isLoading };
}

/** The entries of a trip that have not reached the server yet (waiting, retrying or in flight). */
function waitingFor(entries: OutboxEntry[], id: number): OutboxEntry[] {
  return entries.filter((entry) => (entry.state === 'pending' || entry.state === 'sending') && tripIdOfPath(entry.path) === id);
}

/** How many changes to the people of this trip are still on their way to the server. */
export function usePendingPeople(id: number): number {
  const { entries } = useOutbox('trip');
  return useMemo(() => {
    const kinds = [PARTICIPANT_ADD_KIND, PARTICIPANT_REMOVE_KIND, THIRD_PARTY_ADD_KIND];
    return waitingFor(entries, id).filter((entry) => kinds.includes(entry.kind)).length;
  }, [entries, id]);
}

/** A roll call of this trip and direction that waits in the outbox: the marks it holds, and whether it is still on its way. */
export function usePendingRollCall(id: number, mode: RollMode): { marks: MarkMap | null } {
  const { entries } = useOutbox('trip');
  return useMemo(() => {
    let marks: MarkMap | null = null;
    // Oldest first, so the last one that matches is the latest Save.
    for (const entry of waitingFor(entries, id)) {
      if (entry.kind !== ROLL_CALL_KIND) continue;
      const sent = marksOfBody(entry.body);
      if (sent && sent.mode === mode) marks = sent.marks;
    }
    return { marks };
  }, [entries, id, mode]);
}

/** Whether a "departed" or "returned" mark of this trip is still on its way. */
export function usePendingMark(id: number, mark: 'departed' | 'returned'): boolean {
  const { entries } = useOutbox('trip');
  return useMemo(() => waitingFor(entries, id).some((entry) => entry.kind === (mark === 'departed' ? DEPARTED_KIND : RETURNED_KIND)), [entries, id, mark]);
}
