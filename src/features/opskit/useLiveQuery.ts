import { useEffect, useRef } from 'react';
import { focusManager, type UseQueryResult } from '@tanstack/react-query';

// The one place of the app that knows how to ask "is this screen the focused one?" without a navigator (the Wave B kit's own
// hook: it answers true where there is no navigator, so a story or a test of one component needs none).
import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import {
  useApiQuery,
  type ApiFetcher,
  type ApiPage,
  type ApiQueryOptions,
  type CursorPageMeta,
  type ModuleQueryKey,
} from '@/lib/query';

export interface LiveQueryOptions<T, M extends object, TData, TError>
  // The kit decides when to read again: a caller cannot switch a timer on through TanStack's own option.
  extends Omit<ApiQueryOptions<T, M, TData, TError>, 'refetchInterval' | 'refetchIntervalInBackground' | 'enabled'> {
  /**
   * Read again every this many milliseconds while the screen is focused, for data that cannot send a notice (the room notes
   * that are written on the TV board: 60 000). Left out, there is no timer at all.
   */
  feedInterval?: number;
  /** Default true. False reads nothing and runs no timer, as in TanStack. */
  enabled?: boolean;
}

/**
 * A query for a live board: the data is read when the screen opens, again every time the screen comes back into focus, and
 * (only when `feedInterval` is given) on a timer while the screen is in focus and the app is in the foreground.
 *
 *     const rooms = useLiveQuery(hkKeys.custom('rooms', remind), ({ signal }) => api.get<Rooms>('/housekeeping/rooms', { signal }));
 *     const notes = useLiveQuery(hkKeys.custom('notes', roomNo), fetchNotes, { feedInterval: 60_000, enabled: cardOpen });
 *
 * It never polls by itself. Change notices (the socket) and the pulse (already global) refresh a screen through the module's
 * `onNotice`; this hook adds the one thing they cannot do, which is to catch up when a screen that stayed mounted under another
 * one is shown again. A read that is already running is not started twice, and a screen that is not focused (behind another one)
 * or an app in the background runs no timer. Everything else is `useApiQuery`: the same key rules, the same `{data, meta}`
 * envelope and the same options (`select`, `staleTime`, `persist`, ...).
 */
export function useLiveQuery<T, M extends object = CursorPageMeta, TData = ApiPage<T, M>, TError = Error>(
  key: ModuleQueryKey,
  fetcher: ApiFetcher<T, M>,
  options: LiveQueryOptions<T, M, TData, TError> = {},
): UseQueryResult<TData, TError> {
  const { feedInterval, enabled = true, ...rest } = options;
  const focused = useScreenFocus();
  // The types already leave the two polling options out; a caller that forces them in anyway (an `as` cast) gets no timer.
  const allowed: Record<string, unknown> = { ...rest };
  delete allowed.refetchInterval;
  delete allowed.refetchIntervalInBackground;
  const query = useApiQuery<T, M, TData, TError>(key, fetcher, { ...(allowed as ApiQueryOptions<T, M, TData, TError>), enabled });

  // Always the newest refetch, so the effects below depend only on the facts that should restart them.
  const refetch = useRef(query.refetch);
  useEffect(() => {
    refetch.current = query.refetch;
  });

  // Back in focus: read again (not on the first render: opening the screen already reads).
  const wasFocused = useRef(focused);
  useEffect(() => {
    const returned = focused && !wasFocused.current;
    wasFocused.current = focused;
    if (returned && enabled) void refetch.current({ cancelRefetch: false });
  }, [focused, enabled]);

  // The timer: only with an interval, only in focus, and it skips a tick while the app is in the background.
  const interval = typeof feedInterval === 'number' && Number.isFinite(feedInterval) && feedInterval > 0 ? feedInterval : 0;
  useEffect(() => {
    if (interval === 0 || !focused || !enabled) return undefined;
    const timer = setInterval(() => {
      if (focusManager.isFocused() === false) return;
      void refetch.current({ cancelRefetch: false });
    }, interval);
    return () => clearInterval(timer);
  }, [interval, focused, enabled]);

  return query;
}
