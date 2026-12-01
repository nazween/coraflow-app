/**
 * The read of the sign-in and security screen.
 *
 *   const security = useSecurity({ enabled });
 *   security.state      the parsed answer, or undefined while there is none (loading, or failed with nothing in memory)
 *   security.query      the query itself: `isPending`, `isError`, `error`, `fetchStatus` ("paused" while offline), `refetch`
 *   security.refresh()  asks again; never rejects
 *   security.read()     asks again and answers what the server says (the parsed state), or null when it could not be read
 *
 * GET /me/security goes through the query layer under `['profile', 'security']` with `persist: false`: the passkey list and the
 * e-mail of a connected account stay in memory and are never written to the disk cache. It is read again every time the screen
 * opens (the sign-in methods can change on the website, and no notice reaches the phone for that), when the app comes back to the
 * foreground (the query client's focus manager) and when the connection returns. What is already in memory stays on screen while
 * the phone is offline.
 */
import { useCallback } from 'react';

import type { ApiMeta } from '@/lib/api';
import { useApiQuery } from '@/lib/query';

import { getSecurity, type SecurityState } from './api';
import { securityKey } from './keys';

export interface UseSecurityOptions {
  /** Turn the read off, for a person who may not manage any sign-in method. Default true. */
  enabled?: boolean;
}

export function useSecurity({ enabled = true }: UseSecurityOptions = {}) {
  const query = useApiQuery<SecurityState, ApiMeta>(securityKey(), ({ signal }) => getSecurity(signal), {
    persist: false,
    enabled,
    refetchOnMount: 'always',
  });

  const { refetch } = query;
  const refresh = useCallback(async () => {
    try {
      await refetch();
    } catch {
      // The query keeps the error; a pull to refresh has nothing more to say.
    }
  }, [refetch]);

  /** Reads the server again and answers what it says, or null when that could not be read. Works while the query is still starting. */
  const read = useCallback(async (): Promise<SecurityState | null> => {
    try {
      const result = await refetch();
      return result.status === 'success' ? (result.data?.data ?? null) : null;
    } catch {
      return null;
    }
  }, [refetch]);

  return { state: query.data?.data, query, refresh, read };
}

export type UseSecurity = ReturnType<typeof useSecurity>;
