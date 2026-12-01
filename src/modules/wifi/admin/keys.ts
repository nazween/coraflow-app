import type { ModuleQueryKey } from '@/lib/query';

import { wifiKeys } from '../keys';

/**
 * The query keys of the approver screens. Every key starts with `wifi` (plan section 9.4).
 *
 *   ['wifi', 'requests', 'pending']      the pending device requests (the module's `['wifi', 'requests']` notice key matches it)
 *   ['wifi', 'admin', 'codes', q]        the staff WiFi codes list for one search text
 *   ['wifi', 'admin', 'user', STAFFID]   one person's code (holds the plain code: kept in memory only)
 *
 * Whatever is under `['wifi', 'admin', ...]` is read with `gcTime: 0` and `persist: false`: it leaves memory as soon as the
 * screen that asked for it closes, and never reaches the disk.
 */
export const wifiAdminKeys = {
  /** Everything the approver reads about other people's codes. */
  all: (): ModuleQueryKey => wifiKeys.custom('admin'),
  codes: (q: string): ModuleQueryKey => wifiKeys.custom('admin', 'codes', q),
  codesRoot: (): ModuleQueryKey => wifiKeys.custom('admin', 'codes'),
  /** The staff ID is upper-cased, so the card and the screen of one person share an entry. */
  user: (staffId: string): ModuleQueryKey => wifiKeys.custom('admin', 'user', staffId.trim().toUpperCase()),
  /** The pending requests. */
  requests: (): ModuleQueryKey => wifiKeys.custom('requests', 'pending'),
};
