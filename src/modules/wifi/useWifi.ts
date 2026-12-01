/**
 * The WiFi state of the signed-in person, for the WiFi screen and for the WiFi sheet of Home.
 *
 *   const { state, codeView, saved, query } = useWifi();            // read it (Home's sheet)
 *   const wifi = useWifi({ poll: true });                           // read it and keep it fresh (the WiFi screen)
 *
 * What it does, in one place so that the code is handled by one set of rules:
 *  - GET /wifi through the query layer, under ['wifi', 'detail'], with `persist: false`: the answer holds the code and never
 *    reaches the disk cache (the manifest says `persist: false` too).
 *  - The secure-store mirror (codeStore.ts): after each answer that carries a code, on a personal phone, the code is kept for
 *    the offline screen; when the server says the person has no code, the copy is removed; the copy is read once when the
 *    person is known, so a cold start without a connection still has something to show.
 *  - `codeView`: the code to draw. The live answer's, else the saved one (`source` says which, `asOf` when it was read).
 *  - Polling, only with `poll: true`, only while the screen is focused and the app is in the foreground (never in the
 *    background): every 60 s, and every 5 s for at most 2 minutes while the status is pending_sync. A change notice from the
 *    portal ends the wait at once (the manifest names ['wifi', 'detail']).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import type { ApiMeta } from '@/lib/api';
import { useIsSharedDevice, useMe } from '@/lib/auth';
import { getNetMonitor } from '@/lib/net';
import { useApiQuery } from '@/lib/query';

import { fetchWifi } from './api';
import { PENDING_REFRESH_MS, PENDING_WINDOW_MS, REFRESH_MS, SAVE_REFRESH_MS } from './constants';
import { clearSavedCode, readSavedCode, writeSavedCode, type SavedCode } from './codeStore';
import { wifiDetailKey } from './keys';
import type { WifiCodeView, WifiState } from './types';

export interface UseWifiOptions {
  /** Keep the state fresh while the screen is visible (60 s, and 5 s while a reset is applied). Default false. */
  poll?: boolean;
  /** Turn the query off, for a person who may not open WiFi access. Default true. */
  enabled?: boolean;
}

/** What the screen needs to ask for again, in milliseconds, or false for "do not". A pure function, so the rule is tested alone. */
export function pollInterval(
  state: Pick<WifiState, 'status'> | undefined,
  options: { visible: boolean; waitExpired: boolean },
): number | false {
  if (!options.visible) return false;
  if (state?.status === 'pending_sync' && !options.waitExpired) return PENDING_REFRESH_MS;
  return REFRESH_MS;
}

function subscribeToAppState(notify: () => void): () => void {
  const subscription = AppState.addEventListener('change', notify);
  return () => subscription?.remove();
}

const appStateNow = (): string => AppState.currentState;

/** True while the app is in the foreground. */
function useAppActive(): boolean {
  return useSyncExternalStore(subscribeToAppState, appStateNow, appStateNow) === 'active';
}

export interface UseWifi {
  /** The latest answer of the server, or undefined while there is none (loading, or failed with nothing in memory). */
  state: WifiState | undefined;
  /** The code to draw: the live one, else the one kept on this phone, else null. */
  codeView: WifiCodeView | null;
  /** The copy kept on this phone: undefined until it has been looked for, null when there is none. */
  saved: SavedCode | null | undefined;
  /** The query itself: `isError`, `error`, `isFetching`, `fetchStatus` ("paused" while offline), `dataUpdatedAt`, `refetch`. */
  query: ReturnType<typeof useWifiQuery>;
  /** The status is pending_sync. */
  pending: boolean;
  /** Still pending after the 2 minute window of fast polling: "taking longer than usual". */
  waitExpired: boolean;
  /** Starts the 2 minute window again (a reset was just sent). */
  restartWait: () => void;
  /**
   * Asks again. Never rejects. Offline it starts the read (it runs when the connection returns) and settles at once, so a pull to
   * refresh does not keep its spinner on until then.
   */
  refresh: () => Promise<void>;
}

function useWifiQuery(enabled: boolean, interval: (state: WifiState | undefined) => number | false) {
  return useApiQuery<WifiState, ApiMeta, WifiState>(wifiDetailKey(), ({ signal }) => fetchWifi(signal), {
    enabled,
    // The answer holds the code: it stays out of the disk cache whatever the module flag says.
    persist: false,
    select: (page) => page.data,
    refetchInterval: (query) => interval(query.state.data?.data),
  });
}

export function useWifi(options: UseWifiOptions = {}): UseWifi {
  const { poll = false, enabled = true } = options;
  const staffId = useMe()?.user.staff_id ?? null;
  const shared = useIsSharedDevice();
  const focused = useScreenFocus();
  const active = useAppActive();
  const visible = focused && active;

  const [waitExpired, setWaitExpired] = useState(false);
  const [waitRun, setWaitRun] = useState(0);
  const restartWait = useCallback(() => setWaitRun((run) => run + 1), []);

  const query = useWifiQuery(enabled, (answer) => (poll ? pollInterval(answer, { visible, waitExpired }) : false));
  const state = query.data;
  const pending = state?.status === 'pending_sync';

  // The window of fast polling: 2 minutes from the moment the status turns pending_sync (or from a new reset). The flag is set by
  // the timer and cleared when the window ends or restarts.
  useEffect(() => {
    if (!poll || !pending) return;
    const timer = setTimeout(() => setWaitExpired(true), PENDING_WINDOW_MS);
    return () => {
      clearTimeout(timer);
      setWaitExpired(false);
    };
  }, [poll, pending, waitRun]);

  // --- the copy kept on this phone ----------------------------------------------------------------------------------------

  // What was found for one person. Keyed by the staff ID, so another person never sees it, even for a moment.
  const [found, setFound] = useState<{ staffId: string; saved: SavedCode | null } | null>(null);
  useEffect(() => {
    if (staffId === null) return;
    let cancelled = false;
    void readSavedCode(staffId).then((value) => {
      if (!cancelled) setFound({ staffId, saved: value });
    });
    return () => {
      cancelled = true;
    };
  }, [staffId, shared]);
  const saved: SavedCode | null | undefined = staffId === null ? null : found?.staffId === staffId ? found.saved : undefined;

  // Keeps the copy in step with the server: written when the code is new (or the copy is old), removed when the person has none.
  const lastWritten = useRef<{ staffId: string; code: string; at: number } | null>(null);
  const answerCode = state?.hasCode ? state.code : null;
  const answerParts = state?.parts;
  const answerRotatedAt = state?.rotatedAt ?? null;
  const updatedAt = query.dataUpdatedAt;
  const answerStatus = state?.status;
  useEffect(() => {
    if (staffId === null || answerStatus === undefined) return;
    if (answerCode !== null && answerParts) {
      const last = lastWritten.current;
      const fresh = last !== null && last.staffId === staffId && last.code === answerCode && updatedAt - last.at < SAVE_REFRESH_MS;
      if (fresh) return;
      const record: SavedCode = { code: answerCode, parts: answerParts, rotatedAt: answerRotatedAt, savedAt: updatedAt || Date.now() };
      lastWritten.current = { staffId, code: answerCode, at: record.savedAt };
      void writeSavedCode(staffId, record).then((written) => {
        if (written) setFound({ staffId, saved: record });
      });
    } else if (answerStatus === 'none') {
      // The server says there is no code: a copy that survived would show a code that no longer exists.
      lastWritten.current = null;
      void clearSavedCode(staffId).then(() => setFound({ staffId, saved: null }));
    }
  }, [staffId, answerCode, answerParts, answerRotatedAt, answerStatus, updatedAt]);

  // --- what to draw -------------------------------------------------------------------------------------------------------

  let codeView: WifiCodeView | null = null;
  if (state?.hasCode && state.code !== null) {
    codeView = { code: state.code, parts: state.parts, source: 'live', asOf: updatedAt || null, rotatedAt: state.rotatedAt };
  } else if (state === undefined && saved) {
    codeView = { code: saved.code, parts: saved.parts, source: 'saved', asOf: saved.savedAt, rotatedAt: saved.rotatedAt };
  }

  const client = useQueryClient();
  const { refetch } = query;
  const refresh = useCallback(async () => {
    const running = refetch().catch(() => undefined);
    // Without a connection the query layer pauses the read, and its promise waits for the connection to come back.
    const paused = client.getQueryState(wifiDetailKey())?.fetchStatus === 'paused';
    if (paused || !getNetMonitor().isOnline()) return;
    await running;
  }, [client, refetch]);

  return { state, codeView, saved, query, pending, waitExpired, restartWait, refresh };
}
