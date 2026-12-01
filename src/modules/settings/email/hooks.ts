import type { QueryClient, UseQueryResult } from '@tanstack/react-query';

import type { ApiError, ApiMeta } from '@/lib/api';
import { useApiQuery, type ApiPage } from '@/lib/query';

import { fetchMailSettings } from './api';
import { mailKey, overviewKey } from './keys';
import type { MailSettings } from './schemas';

/**
 * The saved mail settings. The answer holds a login name and a host, so it is kept in memory only (`persist: false`): it never
 * goes to the phone's disk.
 */
export function useMailSettings(): UseQueryResult<MailSettings, ApiError> {
  return useApiQuery<MailSettings, ApiMeta, MailSettings, ApiError>(mailKey(), ({ signal }) => fetchMailSettings(signal), {
    select: (page) => page.data,
    persist: false,
  });
}

/**
 * Puts the server's answer to a save in the cache and tells the Settings top list to read its "host · encryption" line again
 * (that list stays mounted under this screen).
 */
export function storeMailSettings(client: QueryClient, data: MailSettings): void {
  client.setQueryData<ApiPage<MailSettings>>(mailKey(), (old) => ({ meta: old?.meta ?? {}, data }));
  void client.invalidateQueries({ queryKey: overviewKey(), refetchType: 'active' });
}
