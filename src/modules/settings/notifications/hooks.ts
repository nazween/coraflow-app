import { useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { isApiError, type ApiError, type ApiMeta } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { useApiQuery, type ApiPage } from '@/lib/query';
import { errorSentence, haptic, toast, type ErrorLike } from '@/ui';
import { duration } from '@/ui/theme';

import {
  fetchNotificationSettings,
  fetchWhatsAppStatus,
  isGatewayFailure,
  isRateLimited,
  requestPairing,
  type Answer,
} from './api';
import { notificationsKey, overviewKey, whatsappKey } from './keys';
import type { NotificationSettings, WhatsAppStatus } from './schemas';
import {
  QR_LIFETIME_MS,
  QR_POLL_GRACE_MS,
  QR_POLL_MS,
  RATE_LIMIT_NOTICE,
  RATE_LIMIT_NOTICE_MS,
  canPair,
  initialWaState,
  kindOfStatus,
  waReducer,
  type WaState,
} from './waState';

/** The server keeps the WhatsApp answer for 30 seconds, so asking more often than that only returns the same thing. */
export const WHATSAPP_STALE_MS = 30_000;

/** The toast of a switch that did not save (the mockup's words). */
export const SWITCH_NOT_SAVED = "Couldn't save. Check your connection.";

/** How long the "Saved" tick stays: three counts of the numerals' duration (token based, so it follows the theme). */
export const SAVED_TICK_MS = duration.countUp * 3;

// ---------------------------------------------------------------------------------------------------------
// The two reads
// ---------------------------------------------------------------------------------------------------------

/**
 * The switches, the gateway and the exit pass channels. Kept in memory only (`persist: false`): a save sends both switches of
 * a group, so it must be built from what the server said in this run, never from a copy restored from disk; and the gateway
 * address and instance name stay off the phone's disk.
 */
export function useNotificationSettings(): UseQueryResult<NotificationSettings, ApiError> {
  return useApiQuery<NotificationSettings, ApiMeta, NotificationSettings, ApiError>(
    notificationsKey(),
    ({ signal }) => fetchNotificationSettings(signal),
    { select: (page) => page.data, persist: false },
  );
}

/**
 * The WhatsApp state, asked WITHOUT `fresh=1`: the server answers from its 30-second memory, so opening the screen cannot make
 * the portal wait on the gateway. Fresh for 30 seconds, no refetch interval, no retries (a failed request is shown as
 * "Gateway offline" at once), and never written to disk: a saved "Connected" from yesterday would be a wrong answer after a
 * cold start. The Settings top list reads the same key.
 */
export function useWhatsAppStatus(): UseQueryResult<WhatsAppStatus, ApiError> {
  return useApiQuery<WhatsAppStatus, ApiMeta, WhatsAppStatus, ApiError>(
    whatsappKey(),
    ({ signal }) => fetchWhatsAppStatus({ signal }),
    { select: (page) => page.data, staleTime: WHATSAPP_STALE_MS, refetchInterval: false, retry: false, persist: false },
  );
}

// ---------------------------------------------------------------------------------------------------------
// The cache
// ---------------------------------------------------------------------------------------------------------

export function readSettings(client: QueryClient): NotificationSettings | undefined {
  return client.getQueryData<ApiPage<NotificationSettings>>(notificationsKey())?.data;
}

/**
 * Puts the server's answer to a save in the cache, so every screen that reads it shows it without another request, and keeps
 * the Settings top list's "Email and WhatsApp on" line in step (that list stays mounted under this screen).
 */
export function storeSettings(client: QueryClient, data: NotificationSettings): void {
  client.setQueryData<ApiPage<NotificationSettings>>(notificationsKey(), (old) => ({ meta: old?.meta ?? {}, data }));
  client.setQueryData<ApiPage<Record<string, unknown>>>(overviewKey(), (old) =>
    old
      ? {
          ...old,
          data: {
            ...old.data,
            notifications: {
              email_enabled: data.channels.email_enabled,
              whatsapp_enabled: data.channels.whatsapp_enabled,
            },
          },
        }
      : old,
  );
  void client.invalidateQueries({ queryKey: overviewKey(), refetchType: 'active' });
}

/** A fresh answer about WhatsApp goes under the shared key: the Settings top list shows the same capsule. */
export function storeStatus(client: QueryClient, answer: Answer<WhatsAppStatus>): void {
  client.setQueryData<ApiPage<WhatsAppStatus>>(whatsappKey(), { data: answer.data, meta: answer.meta });
}

/** The server forgets its WhatsApp answer when a channel or the gateway is saved; ask again so the card shows the new state. */
export function refreshStatus(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: whatsappKey(), refetchType: 'active' });
}

// ---------------------------------------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------------------------------------


/** One sentence for a switch that did not save: the rate limit in its own words, the mockup's sentence otherwise. */
export function switchFailureMessage(error: unknown): string {
  return isRateLimited(error) ? 'Try again in a minute.' : SWITCH_NOT_SAVED;
}

/** The sentence under a refused save: the rate limit in its own words, else the server's. */
export function failureSentence(error: unknown): string {
  if (isRateLimited(error)) return 'Try again in a minute.';
  return errorSentence((error ?? null) as ErrorLike | null);
}

/**
 * Runs saves one after another. Both switches of a group travel in one body that is built from the newest stored values, so
 * two quick flips must not overlap: the second waits for the first and then reads the first one's answer. A job that fails
 * does not stop the ones behind it.
 */
export function useSaveQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const run = tail.current.then(job);
    tail.current = run.catch(() => undefined);
    return run;
  }, []);
}

/**
 * One save at a time for a form: `enter()` answers false while an earlier save is still out (a second press sends nothing)
 * and `leave()` frees it. A ref, not state, so a press right after the first one is already refused.
 */
export function useSaveGuard(): { enter: () => boolean; leave: () => void } {
  const [guard] = useState(() => {
    let busy = false;
    return {
      enter: () => {
        if (busy) return false;
        busy = true;
        return true;
      },
      leave: () => {
        busy = false;
      },
    };
  });
  return guard;
}

// ---------------------------------------------------------------------------------------------------------
// The WhatsApp card
// ---------------------------------------------------------------------------------------------------------

export interface WhatsAppCardApi {
  state: WaState;
  online: boolean;
  /** "Check status": asks the server NOW (fresh=1). */
  check: () => void;
  /** "Show QR code" and "Refresh QR code". */
  pair: () => void;
}

/** What the card starts from: the cached answer when there is one (the top list or an earlier visit asked), else Checking. */
function startState(client: QueryClient): WaState {
  const cached = client.getQueryData<ApiPage<WhatsAppStatus>>(whatsappKey());
  return cached ? waReducer(initialWaState, { type: 'answer', status: cached.data }) : initialWaState;
}

/**
 * Everything the WhatsApp card does besides drawing:
 *  - opening reads the cached answer (no `fresh`);
 *  - "Check status" asks `fresh=1` and writes the answer under the shared key;
 *  - "Show QR code" asks the gateway for a code; while it is shown the status is asked with `fresh=1` every 5 seconds, until
 *    the phone is connected (the card turns Connected by itself, the panel folds, a toast says so);
 *  - after 60 seconds without a scan the code is marked expired.
 * Nothing here sends a test message, and nothing retries by itself: every request starts from a tap, from the screen opening
 * or from the poll that the shown code asked for.
 */
export function useWhatsAppCard(): WhatsAppCardApi {
  const client = useQueryClient();
  const online = useIsOnline();
  const query = useWhatsAppStatus();
  const [state, dispatch] = useReducer(waReducer, client, startState);

  const latest = useRef({ state, online });
  useEffect(() => {
    latest.current = { state, online };
  });
  const mounted = useRef(true);
  const checking = useRef(false);
  const pairing = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    const abort = new AbortController();
    controller.current = abort;
    return () => {
      mounted.current = false;
      abort.abort();
    };
  }, []);

  // What the cache says (opening the screen, or the top list or another phone's change refreshing it). Keyed on the time of
  // the answer too: a refresh that brings the same answer after a failed one must still take the card out of Gateway offline.
  const { data, dataUpdatedAt } = query;
  useEffect(() => {
    if (data) dispatch({ type: 'answer', status: data });
  }, [data, dataUpdatedAt]);

  // The read failed and there is no answer to show, or only one older than the server's own 30-second memory (an old
  // "Connected" with no sign that asking again failed would be a wrong answer); or it cannot be asked yet because the phone
  // has no connection. A code on screen is left alone: the poll keeps the answer young while it runs.
  const { isError } = query;
  const hasData = data !== undefined;
  const panelOpen = state.panelOpen;
  const paused = query.fetchStatus === 'paused' && !hasData;
  useEffect(() => {
    const failed = isError && !panelOpen && (!hasData || Date.now() - dataUpdatedAt > WHATSAPP_STALE_MS);
    if (failed) dispatch({ type: 'offline' });
    else if (paused) dispatch({ type: 'answer', status: { enabled: true, connected: false, state: 'unknown' } });
  }, [isError, hasData, dataUpdatedAt, panelOpen, paused]);

  const check = useCallback(() => {
    if (checking.current || !latest.current.online) return;
    checking.current = true;
    dispatch({ type: 'check' });
    void (async () => {
      try {
        const answer = await fetchWhatsAppStatus({ fresh: true, signal: controller.current?.signal });
        if (!mounted.current) return;
        storeStatus(client, answer);
        dispatch({ type: 'answer', status: answer.data, asked: true });
        if (kindOfStatus(answer.data) === 'connected') haptic('success');
      } catch (error) {
        if (!mounted.current) return;
        // A 403 means the role was taken away; the screen's own gate shows that. Everything else is "could not check".
        if (!(isApiError(error) && error.isAborted())) dispatch({ type: 'offline' });
      } finally {
        checking.current = false;
      }
    })();
  }, [client]);

  const pair = useCallback(() => {
    if (pairing.current || !latest.current.online || !canPair(latest.current.state.kind)) return;
    pairing.current = true;
    dispatch({ type: 'pair' });
    void (async () => {
      try {
        const code = await requestPairing();
        if (!mounted.current) return;
        dispatch({ type: 'paired', image: code.image, at: Date.now() });
        // Already connected: the server forgot its answer when it paired, so the next read tells the truth.
        if (code.image === null) refreshStatus(client);
      } catch (error) {
        if (!mounted.current) return;
        if (isRateLimited(error)) {
          dispatch({ type: 'pairRefused', notice: RATE_LIMIT_NOTICE });
        } else if (isGatewayFailure(error)) {
          dispatch({ type: 'offline' });
        } else {
          dispatch({ type: 'pairRefused' });
          haptic('error');
          toast({ message: errorSentence((error ?? null) as ErrorLike | null), tone: 'danger' });
        }
      } finally {
        pairing.current = false;
      }
    })();
  }, [client]);

  // While a code is shown: the status every 5 seconds, with fresh=1, until the phone is connected. An expired code cannot be
  // scanned, so the poll stops QR_POLL_GRACE_MS after expiry (two more beats catch a phone linked just after the minute) and
  // starts again with the next code ("Refresh QR code"). "Check status" still reads the state by hand.
  const shown = state.panelOpen && state.qr !== null;
  const shownAt = shown ? state.qrAt : null;
  useEffect(() => {
    if (!shown) return undefined;
    let stopped = false;
    let inFlight = false;
    const abort = new AbortController();
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      stopped = true;
      if (timer !== undefined) clearInterval(timer);
    };
    const beat = async () => {
      const now = Date.now();
      dispatch({ type: 'tick', now });
      if (shownAt !== null && now - shownAt > QR_LIFETIME_MS + QR_POLL_GRACE_MS) {
        stop();
        return;
      }
      if (inFlight || !latest.current.online) return;
      inFlight = true;
      try {
        const answer = await fetchWhatsAppStatus({ fresh: true, signal: abort.signal });
        if (stopped) return;
        storeStatus(client, answer);
        dispatch({ type: 'answer', status: answer.data });
      } catch {
        // A missed beat is not news. The next one asks again.
      } finally {
        inFlight = false;
      }
    };
    timer = setInterval(() => void beat(), QR_POLL_MS);
    return () => {
      stop();
      abort.abort();
    };
  }, [client, shown, shownAt]);

  // The rate limit sentence stays for a minute (the limit's own window), unless the person does something first.
  const noticeShown = state.notice !== null;
  useEffect(() => {
    if (!noticeShown) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'clearNotice' }), RATE_LIMIT_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [noticeShown, state.notice]);

  // The code is marked expired after 60 seconds without a scan.
  useEffect(() => {
    if (!shown || state.qrAt === null || state.expired) return undefined;
    const left = Math.max(0, QR_LIFETIME_MS - (Date.now() - state.qrAt));
    const timer = setTimeout(() => dispatch({ type: 'expire' }), left);
    return () => clearTimeout(timer);
  }, [shown, state.qrAt, state.expired]);

  // The phone was linked while the code was on screen: success haptic and a toast (the mockup's "WhatsApp connected").
  const wasShown = useRef(false);
  useEffect(() => {
    if (state.kind === 'connected' && wasShown.current) {
      haptic('success');
      toast({ message: 'WhatsApp connected' });
    }
    wasShown.current = shown;
  }, [shown, state.kind]);

  return { state, online, check, pair };
}
