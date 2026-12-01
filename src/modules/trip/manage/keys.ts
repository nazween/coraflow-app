import { canonicalId, type DetailId, type ModuleQueryKey } from '@/lib/query';

import { tripKeys } from '../keys';

/**
 * The query keys of part 2. Every key starts with `trip` (plan section 9.4). The lists of part 2 (`manage`, `history`,
 * `security`) use part 1's `tripListKey(scope)`, so the cache helpers of part 1 follow them.
 *
 *   ['trip', 'detail', id, 'roll-call']    who was ticked at the gate (under the trip's own key: a notice for the trip, such as
 *                                          `roll_call` from another gate phone, makes it stale too)
 *   ['trip', 'departments']                the department names a trip can be made for
 */
export function rollCallKey(id: DetailId): ModuleQueryKey {
  return tripKeys.custom('detail', canonicalId(id), 'roll-call');
}

export const departmentsKey: ModuleQueryKey = tripKeys.custom('departments');
