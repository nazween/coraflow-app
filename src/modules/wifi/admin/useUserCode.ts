/**
 * One person's WiFi code, for the card and the screen of the approver (WIFI-07 to WIFI-09).
 *
 *   GET /wifi/admin/users/{staffId} through the query layer, under ['wifi', 'admin', 'user', STAFFID], with
 *   `persist: false` (it holds a plain code) and `gcTime: 0` (it leaves memory as soon as nothing shows it).
 *
 * While the card is in front it asks again every 60 s, and every 5 s (for at most 2 minutes) while the status is pending_sync,
 * which is how a reset or a MAC-lock change shows up once the on-site machine has applied it. It never asks in the background.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import type { ApiMeta } from '@/lib/api';
import { useApiQuery } from '@/lib/query';

import { PENDING_WINDOW_MS } from '../constants';
import { pollInterval } from '../useWifi';
import { fetchUserCode, isRoutableStaffId } from './api';
import { wifiAdminKeys } from './keys';
import type { AdminUserCode } from './types';

function subscribeToAppState(notify: () => void): () => void {
  const subscription = AppState.addEventListener('change', notify);
  return () => subscription?.remove();
}

const appStateNow = (): string => AppState.currentState;

/** True while the app is in the foreground. */
function useAppActive(): boolean {
  return useSyncExternalStore(subscribeToAppState, appStateNow, appStateNow) === 'active';
}

function useUserCodeQuery(staffId: string, enabled: boolean, interval: (state: AdminUserCode | undefined) => number | false) {
  return useApiQuery<AdminUserCode, ApiMeta, AdminUserCode>(wifiAdminKeys.user(staffId), ({ signal }) => fetchUserCode(staffId, signal), {
    enabled: enabled && isRoutableStaffId(staffId),
    // The answer holds another person's plain code: never on the disk, and out of memory when the screen closes.
    persist: false,
    gcTime: 0,
    select: (page) => page.data,
    refetchInterval: (query) => interval(query.state.data?.data),
  });
}

export interface UseUserCode {
  /** The latest answer, or undefined while there is none. */
  state: AdminUserCode | undefined;
  query: ReturnType<typeof useUserCodeQuery>;
  /** The status is pending_sync: a reset or a MAC-lock change is being applied on site. */
  pending: boolean;
  /** Still pending after the 2 minutes of fast asking: "taking longer than usual". */
  waitExpired: boolean;
  /** Starts the 2 minute window again (a change was just sent). */
  restartWait: () => void;
  /** Asks again. Never rejects. */
  refresh: () => Promise<void>;
}

export function useUserCode(staffId: string, enabled: boolean): UseUserCode {
  const focused = useScreenFocus();
  const active = useAppActive();
  const visible = focused && active;

  const [waitExpired, setWaitExpired] = useState(false);
  const [waitRun, setWaitRun] = useState(0);
  const restartWait = useCallback(() => setWaitRun((run) => run + 1), []);

  const query = useUserCodeQuery(staffId, enabled, (answer) => pollInterval(answer, { visible, waitExpired }));
  const state = query.data;
  const pending = state?.status === 'pending_sync';

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setWaitExpired(true), PENDING_WINDOW_MS);
    return () => {
      clearTimeout(timer);
      setWaitExpired(false);
    };
  }, [pending, waitRun]);

  const { refetch } = query;
  const refresh = useCallback(async () => {
    await refetch().catch(() => undefined);
  }, [refetch]);

  return { state, query, pending, waitExpired, restartWait, refresh };
}
