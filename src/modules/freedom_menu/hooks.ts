import { useApiQuery } from '@/lib/query';
import type { ApiMeta } from '@/lib/api';

import { fetchFreedomMenu } from './api';
import { FREEDOM_MENU_KEY } from './keys';
import type { FreedomMenu } from './types';

/** The price list is read again when the copy on the phone is older than this (wave A plan 3.6). */
export const STALE_AFTER_MS = 5 * 60 * 1000;

/**
 * The price list as a query on `['freedom_menu', 'list']`. `query.data?.data` is the `FreedomMenu`.
 *
 * It is persisted with the rest of the module, so the list reads offline from the last copy. Nothing pushes a change to
 * the phone, so it asks again when it mounts with a copy older than five minutes, on pull to refresh and when the phone comes
 * back online (the query client's defaults). Pass `enabled: false` to hold the read back, for example without the capability.
 */
export function useFreedomMenu(options: { enabled?: boolean } = {}) {
  return useApiQuery<FreedomMenu, ApiMeta>(FREEDOM_MENU_KEY, ({ signal }) => fetchFreedomMenu(signal), {
    staleTime: STALE_AFTER_MS,
    enabled: options.enabled ?? true,
  });
}
