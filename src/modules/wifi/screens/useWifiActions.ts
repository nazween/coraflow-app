/**
 * What the person can do on the WiFi screen: reset the code, sign a device out, and the follow-up of a device request. All
 * three need a connection and none is queued: a reset or a sign-out that waited for hours would act on something the person no
 * longer means. Each one asks first where the website does (reset and sign-out are destructive), tells the person what
 * happened in a toast, and keeps the screen's picture in step with the server's through the query cache: the cache is the only
 * place that remembers "this device is being signed out", so the row reads "Signing out…" until the next answer of the server
 * drops it from the list.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError, type ApiMeta } from '@/lib/api';
import { requireOnline } from '@/lib/net';
import type { ApiPage } from '@/lib/query';
import { confirm, errorSentence, haptic, toast, type ErrorLike, type SheetProps } from '@/ui';

import { isSignableMac, resetCode, signOutDevice } from '../api';
import { plural, resetsLeft, waitText } from '../format';
import { wifiDetailKey } from '../keys';
import type { RequestAnswer } from '../schemas';
import type { WifiDevice, WifiState } from '../types';
import type { UseWifi } from '../useWifi';

type Opener = SheetProps['opener'];

export interface WifiActions {
  /** A reset request is on its way (the "Reset my code" row is grey meanwhile). */
  resetting: boolean;
  /** "Reset my code": asks first, naming the resets left. */
  resetWithConfirm: (opener?: Opener) => void;
  /** "Create my code" and "Try again" after a failed reset: the same reset, with nothing to confirm. */
  resetNow: () => void;
  signOut: (device: WifiDevice, opener?: Opener) => void;
  /** The request sheet sent a request: shows it as pending at once and reads the state again. */
  requestSent: (answer: RequestAnswer | null) => void;
  /** Reads the state again (after a refusal that means the picture is old). */
  refresh: () => void;
}

type Client = ReturnType<typeof useQueryClient>;

/** Writes a change into the cached WiFi state, keeping the envelope shape the query layer stores. */
function patchState(client: Client, change: (state: WifiState) => WifiState): void {
  client.setQueryData<ApiPage<WifiState, ApiMeta>>(wifiDetailKey(), (page) => (page ? { ...page, data: change(page.data) } : page));
}

/** Marks one device as being signed out (or not) in the cached state. */
function markSigningOut(client: Client, key: string, value: boolean): void {
  patchState(client, (state) => ({
    ...state,
    devices: state.devices.map((device) => (device.key === key ? { ...device, signingOut: value } : device)),
  }));
}

/** The sentence for a reset that did not go through; a 429 carries the server's wait. */
export function resetFailedSentence(error: unknown): string {
  if (isApiError(error) && error.status === 429) {
    return error.retryAfter
      ? `No resets left right now. Try again in ${waitText(error.retryAfter)}.`
      : 'No resets left right now. Try again later.';
  }
  return errorSentence(error as ErrorLike);
}

/** The sentence for a sign-out that did not go through. */
export function signOutFailedSentence(error: unknown): string {
  if (isApiError(error) && error.status === 429) {
    return error.retryAfter
      ? `Too many sign-outs for now. Try again in ${waitText(error.retryAfter)}.`
      : 'Too many sign-outs for now. Try again later.';
  }
  return errorSentence(error as ErrorLike);
}

export function useWifiActions(wifi: UseWifi): WifiActions {
  const client = useQueryClient();
  const { state, refresh, restartWait } = wifi;

  const [resetting, setResetting] = useState(false);
  const resettingRef = useRef(false);
  const inFlight = useRef(new Set<string>());

  // The newest state, for handlers that run after a confirmation sheet has been open for a while.
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });

  // A device the person signed out is done when the list no longer shows it: say so, and how many slots are free.
  const devices = state?.devices;
  const free = state ? Math.max(0, state.deviceLimit - state.devicesUsed) : 0;
  const previous = useRef<WifiDevice[] | undefined>(undefined);
  useEffect(() => {
    const before = previous.current;
    previous.current = devices;
    if (!before || !devices) return;
    const listed = new Set(devices.map((device) => device.key));
    if (before.some((device) => device.signingOut && !listed.has(device.key))) {
      haptic('success');
      toast({ message: `Signed out · ${plural(free, 'slot')} free` });
    }
  }, [devices, free]);

  const refreshNow = useCallback(() => {
    void refresh();
  }, [refresh]);

  // --- reset --------------------------------------------------------------------------------------------------------------

  const doReset = useCallback(async () => {
    if (resettingRef.current) return;
    resettingRef.current = true;
    setResetting(true);
    try {
      await resetCode();
      // Reads that were already on their way may carry the old status: drop them, then show the new one at once.
      await client.cancelQueries({ queryKey: wifiDetailKey() });
      patchState(client, (current) => ({
        ...current,
        status: 'pending_sync',
        resets: { ...current.resets, left: Math.max(0, current.resets.left - 1) },
      }));
      restartWait();
      refreshNow();
    } catch (error) {
      haptic('error');
      toast({ message: resetFailedSentence(error), tone: 'danger' });
      // A refusal means the picture is old (a reset is already in progress, or the day's resets are used): read it again.
      if (isApiError(error) && (error.isValidation() || error.status === 429 || error.isConflict())) refreshNow();
    } finally {
      resettingRef.current = false;
      setResetting(false);
    }
  }, [client, refreshNow, restartWait]);

  const resetNow = useCallback(() => {
    requireOnline(() => void doReset(), { toast });
  }, [doReset]);

  const resetWithConfirm = useCallback(
    (opener?: Opener) => {
      requireOnline(
        () => {
          const left = latest.current?.resets.left ?? 0;
          void confirm({
            title: 'Reset your WiFi code?',
            message: `Every device using the old code is signed out. You have ${resetsLeft(left)}.`,
            confirmLabel: 'Reset code',
            destructive: true,
            opener,
          }).then((sure) => {
            if (!sure) return;
            haptic('warning');
            return doReset();
          });
        },
        { toast },
      );
    },
    [doReset],
  );

  // --- sign a device out --------------------------------------------------------------------------------------------------

  const doSignOut = useCallback(
    async (device: WifiDevice, opener?: Opener) => {
      if (!isSignableMac(device.mac) || inFlight.current.has(device.key)) return;
      inFlight.current.add(device.key);
      try {
        const sure = await confirm({
          title: `Sign out ${device.name}?`,
          message: 'It can reconnect with your code. To stop it for good, reset your code.',
          confirmLabel: 'Sign out device',
          destructive: true,
          opener,
        });
        if (!sure) return;
        haptic('warning');
        markSigningOut(client, device.key, true);
        try {
          await signOutDevice(device.mac);
          refreshNow();
        } catch (error) {
          // It did not go through: the row is a button again.
          markSigningOut(client, device.key, false);
          haptic('error');
          if (isApiError(error) && error.isNotFound()) {
            toast({ message: 'That device is not signed in any more.', tone: 'info' });
            refreshNow();
          } else {
            toast({ message: signOutFailedSentence(error), tone: 'danger' });
          }
        }
      } finally {
        inFlight.current.delete(device.key);
      }
    },
    [client, refreshNow],
  );

  const signOut = useCallback(
    (device: WifiDevice, opener?: Opener) => {
      requireOnline(() => void doSignOut(device, opener), { toast });
    },
    [doSignOut],
  );

  // --- ask for another device ---------------------------------------------------------------------------------------------

  const requestSent = useCallback(
    (answer: RequestAnswer | null) => {
      if (answer) {
        patchState(client, (current) => ({
          ...current,
          request: {
            ...current.request,
            canRequest: false,
            pending: { id: answer.id, requestedLimit: answer.requested_limit, createdAt: answer.created_at ?? null },
          },
        }));
      }
      haptic('success');
      toast({ message: 'Request sent to IT' });
      refreshNow();
    },
    [client, refreshNow],
  );

  return { resetting, resetWithConfirm, resetNow, signOut, requestSent, refresh: refreshNow };
}
