import { useCallback, useEffect, useRef, useState } from 'react';
import { isCancelledError, useQueryClient } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { NEEDS_CONNECTION_MESSAGE, getNetMonitor } from '@/lib/net';
import { STALE_TIME_MS, type ApiPage } from '@/lib/query';
import { errorSentence, toast, type ErrorLike } from '@/ui';

import { getHome } from '../api';
import { homeSummaryKey } from '../keys';
import type { HomeData } from '../types';
import { useViewAsStore } from './viewAs';

/** The capability that shows the control. The server also refuses `?as=` without it. */
export const VIEW_AS_CAP = 'home.view_as';

export interface UseViewAs {
  /** The layout to ask Home for: the preview, or undefined for the person's own. Never set without the capability. */
  profile: string | undefined;
  /** Whether the person may preview at all. */
  allowed: boolean;
  /** A layout that was chosen and is still being loaded (the screen keeps showing the one before until it is here). */
  loading: string | null;
  /**
   * The person picked a layout. `own` is the person's own layout: picking it ends the preview. A layout that has never been loaded
   * is fetched first and shown when it arrives, so the screen (and this control) never drops to a skeleton or an error
   * with no way back; when that fails, the choice is undone with a toast.
   */
  choose: (profile: string, own: string) => Promise<void>;
}

/**
 * "Viewing as" for the Home tab (wave A plan D11). The choice is kept in the small store of `viewAs.ts` (memory only, gone at
 * sign-out), and goes without the capability: a person who loses `home.view_as` is back on their own layout.
 */
export function useViewAs(): UseViewAs {
  const client = useQueryClient();
  const allowed = useCan(VIEW_AS_CAP);
  const stored = useViewAsStore((state) => state.profile);
  const [loading, setLoading] = useState<string | null>(null);
  const latest = useRef<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The capability went away (or the switch was turned off): nothing stays previewed.
  useEffect(() => {
    if (!allowed && stored !== null) useViewAsStore.getState().reset();
  }, [allowed, stored]);

  const choose = useCallback(
    async (profile: string, own: string) => {
      const target = profile === own ? null : profile;
      const key = homeSummaryKey(target ?? undefined);
      latest.current = profile;

      if (client.getQueryData(key) === undefined) {
        if (!getNetMonitor().isOnline()) {
          toast({ message: NEEDS_CONNECTION_MESSAGE, tone: 'info' });
          return;
        }
        setLoading(profile);
        try {
          await client.fetchQuery<ApiPage<HomeData, ApiMeta>>({
            queryKey: [...key],
            queryFn: ({ signal }) => getHome(target, signal),
            staleTime: STALE_TIME_MS,
          });
        } catch (error) {
          if (mounted.current && latest.current === profile) {
            setLoading(null);
            // A reorder of the tiles stops reads of Home that are on their way (so that none paints the old order back): that
            // is not a failure, the person just picks again.
            if (!isCancelledError(error)) toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
          }
          return;
        }
        // A newer choice, or leaving the screen, while this one was loading: the newer one decides.
        if (!mounted.current || latest.current !== profile) return;
        setLoading(null);
      }
      useViewAsStore.getState().choose(target);
    },
    [client],
  );

  return { profile: allowed ? (stored ?? undefined) : undefined, allowed, loading, choose };
}
