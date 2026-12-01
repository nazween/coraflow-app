/**
 * The query keys of part 2. They all start with `exit_pass` (part 1's `exitPassKeys`), so a notice that names the module root makes
 * them stale with everything else:
 *
 *   ['exit_pass', 'approvals', {status, ...filters}]   a page list of the approvals screen (and the Inbox section: the pending one)
 *   ['exit_pass', 'gate']                              the passes that are ready for the gate today
 *   ['exit_pass', 'departures']                        everyone leaving today, with the summary
 *   ['exit_pass', 'counts']                            `GET /exit-passes/counts` (part 1 named this key)
 */
import type { ModuleQueryKey } from '@/lib/query';

import { exitPassKeys } from '../keys';
import type { ApprovalFilters } from './types';

/** The unfiltered pending list: what the Inbox section and a first visit to the approvals screen read. */
export const PENDING_FILTERS: ApprovalFilters = { status: 'pending' };

/**
 * The filters as they go into the key: departments sorted (so the same choice made in another order is one list) and empty
 * fields dropped (the key and the request then say the same thing).
 */
export function normalizeFilters(filters: ApprovalFilters): ApprovalFilters {
  const out: ApprovalFilters = { status: filters.status };
  const q = filters.q?.trim();
  if (q) out.q = q;
  if (filters.department && filters.department.length > 0) out.department = [...new Set(filters.department)].sort();
  if (filters.transfer_mode) out.transfer_mode = filters.transfer_mode;
  if (filters.leave_type) out.leave_type = filters.leave_type;
  if (filters.departure_date) out.departure_date = filters.departure_date;
  if (filters.return_date) out.return_date = filters.return_date;
  return out;
}

export function approvalsRoot(): ModuleQueryKey {
  return exitPassKeys.custom('approvals');
}

export function approvalsKey(filters: ApprovalFilters): ModuleQueryKey {
  return exitPassKeys.custom('approvals', normalizeFilters(filters));
}

export function gateKey(): ModuleQueryKey {
  return exitPassKeys.custom('gate');
}

export function departuresKey(): ModuleQueryKey {
  return exitPassKeys.custom('departures');
}

export function countsKey(): ModuleQueryKey {
  return exitPassKeys.counts();
}
