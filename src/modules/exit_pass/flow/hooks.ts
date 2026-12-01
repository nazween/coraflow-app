/**
 * Hooks the approvals and gate screens share: the routes, the lists and counts as queries, the approver's decision with its Undo,
 * and the writes still on the phone.
 */
import { useCallback } from 'react';
import { keepPreviousData } from '@tanstack/react-query';

import { useUndoableAction } from '@/features/workflow';
import { useOutbox } from '@/lib/outbox';
import { useApiInfiniteQuery, useApiQuery } from '@/lib/query';

import { EXIT_PASS_MODULE, fetchPassForm } from '../api';
import { DEFAULT_LEAVE_TYPES, DEFAULT_TRANSFER_MODES } from '../choices';
import { passFormKey } from '../keys';
import type { Choice, ExitPass } from '../types';
import {
  SECURITY_APPROVE_KIND,
  SECURITY_REJECT_KIND,
  approveEntry,
  fetchApprovals,
  fetchCounts,
  fetchDepartures,
  fetchGate,
  rejectEntry,
} from './api';
import { clearDecided, markDecided } from './decisions';
import { approvalsKey, countsKey, departuresKey, gateKey, PENDING_FILTERS } from './keys';
import type { ApprovalFilters, ApprovalsMeta, ApproverDecision, DeparturesMeta, FlowCounts } from './types';

export const PENDING_ROUTE = '/m/exit_pass/pending';
export const GATE_ROUTE = '/m/exit_pass/security-check';
export const SCAN_ROUTE = '/m/exit_pass/security-check/scan';
export const DEPARTURES_ROUTE = '/m/exit_pass/departures';

/** The search box of the approvals screen waits this long after the last key before it asks the server, and takes this many characters. */
export const SEARCH_DEBOUNCE_MS = 300;
export const SEARCH_MAX_LENGTH = 100;

/** The route of a pass's detail. */
export function passRoute(id: number): string {
  return `/m/exit_pass/${id}`;
}

/**
 * One approvals list. The approvals screen asks for the same key as its `CursorList` does (the two share one query), to read the
 * pending count and the departments from the first page; the Inbox section asks for the unfiltered pending list.
 */
export function useApprovals(filters: ApprovalFilters, options: { enabled?: boolean; keepPrevious?: boolean } = {}) {
  return useApiInfiniteQuery<ExitPass, ApprovalsMeta>(
    approvalsKey(filters),
    ({ cursor, signal }) => fetchApprovals(filters, cursor, signal),
    { enabled: options.enabled, placeholderData: options.keepPrevious ? keepPreviousData : undefined },
  );
}

/** The first page of the unfiltered pending list: the Inbox section's rows. The same query as the approvals screen's first visit. */
export function usePendingRows(enabled = true) {
  return useApprovals(PENDING_FILTERS, { enabled });
}

/** The first page of the passes that are ready for the gate. */
export function useGateRows(enabled = true) {
  return useApiInfiniteQuery<ExitPass>(gateKey(), ({ cursor, signal }) => fetchGate(cursor, signal), { enabled });
}

/** The first page of everyone leaving today, with the summary in `meta`. */
export function useDepartures(enabled = true) {
  return useApiInfiniteQuery<ExitPass, DeparturesMeta>(departuresKey(), ({ cursor, signal }) => fetchDepartures(cursor, signal), { enabled });
}

/** The numbers on the hub's Approvals and Gate rows. */
export function useFlowCounts(enabled: boolean) {
  return useApiQuery<FlowCounts, Record<string, unknown>, FlowCounts>(countsKey(), ({ signal }) => fetchCounts(signal), {
    enabled,
    select: (page) => page.data,
  });
}

/**
 * The choices of the filter sheet: the server's lists from part 1's form call (the same query as the new-pass form), or the six
 * leave types and two transfer modes. It asks only while the filter is on offer (`enabled`).
 */
export function useFilterChoices(enabled: boolean): { leaveTypes: readonly Choice[]; transferModes: readonly Choice[] } {
  const form = useApiQuery(passFormKey(), ({ signal }) => fetchPassForm(signal), { enabled, select: (page) => page.data });
  return { leaveTypes: form.data?.leave_types ?? DEFAULT_LEAVE_TYPES, transferModes: form.data?.transfer_modes ?? DEFAULT_TRANSFER_MODES };
}

/** The writes of the gate. */
export const GATE_KINDS: readonly string[] = [SECURITY_APPROVE_KIND, SECURITY_REJECT_KIND];

/**
 * How many writes of this module are still on the phone (waiting, or being sent): the offline banner's count. `kinds` narrows it to
 * some kinds of write (the gate screens count the gate's own actions).
 */
export function useWaitingWrites(kinds?: readonly string[]): number {
  const { entries } = useOutbox(EXIT_PASS_MODULE);
  return entries.filter((entry) => (entry.state === 'pending' || entry.state === 'sending') && (!kinds || kinds.includes(entry.kind))).length;
}

export interface DecideOptions {
  /** Why it was rejected. Required for a rejection. */
  reason?: string;
  /** Waits this long before the Undo toast shows, so that the approve animation is seen first. */
  toastDelayMs?: number;
}

/**
 * An approver's decision with the 5 seconds of Undo (plan 9.5): the pass is marked decided at once (its row folds away and the
 * pending count goes down), the write goes into the outbox 5 seconds ahead, and Undo cancels it so that the server never hears of
 * it. Answers the outbox entry's id, or null when nothing could be saved.
 */
export function useDecide() {
  const undoable = useUndoableAction();
  return useCallback(
    (pass: Pick<ExitPass, 'id'>, decision: ApproverDecision, options: DecideOptions = {}) => {
      const approving = decision === 'approve';
      return undoable.run({
        enqueue: approving ? approveEntry(pass.id) : rejectEntry(pass.id, options.reason ?? ''),
        optimistic: () => markDecided(pass.id, decision),
        rollback: () => clearDecided(pass.id),
        message: approving ? 'Approved' : 'Rejected',
        toastDelayMs: options.toastDelayMs,
      });
    },
    [undoable],
  );
}
