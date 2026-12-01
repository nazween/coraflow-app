import { useEffect, useId, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import { ApiError } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useApiQuery, type CursorPageMeta } from '@/lib/query';

import { fetchGuests, fetchMyDevice, fetchOccupancy, fetchPhotoRecords } from './api';
import { getDeviceSecret } from './deviceSecret';
import { refusalOf, stateAfterRefusal } from './errors';
import { DATA_ROOT, deviceKey, guestsKey, occupancyKey, photosKey } from './keys';
import type { DeviceState, Guest, Occupancy, PhotoRecord } from './schemas';

/** How often the Waiting screen asks again while it is visible (acceptance 5). */
export const WAITING_REFRESH_MS = 15_000;

/**
 * Blocks screenshots and screen recording while the calling screen or sheet is mounted. Every mounted instance gets its own
 * key: expo-screen-capture keeps the keys in one set and allows capture again as soon as the set is empty, so with one shared
 * key the first screen to close (the guest sheet) would let capture through while the list underneath is still on screen.
 */
export function useBlockScreenCapture(): void {
  const id = useId();
  usePreventScreenCapture(`guest_id:${id}`);
}

function subscribeToAppState(notify: () => void): () => void {
  const subscription = AppState.addEventListener('change', notify);
  return () => subscription?.remove();
}

const appStateNow = (): string => AppState.currentState;

/** True while the app is in the foreground. Guest data is covered whenever this is false (the app switcher shows a snapshot). */
export function useAppActive(): boolean {
  return useSyncExternalStore(subscribeToAppState, appStateNow, appStateNow) === 'active';
}

/** The signed-in person's staff ID: the key of their device secret. */
export function useStaffId(): string | null {
  return useMe()?.user.staff_id ?? null;
}

/** True while the screen is the focused one and the app is in the foreground. */
export function useVisible(): boolean {
  const focused = useScreenFocus();
  const active = useAppActive();
  return focused && active;
}

/**
 * The milliseconds until the next refresh of the Waiting screen: every 15 s while the phone waits for an Admin and the screen
 * is visible, never otherwise. (A notice from the portal refreshes it at once, through the manifest's `onNotice`.)
 */
export function waitingInterval(state: DeviceState | undefined, visible: boolean): number | false {
  return visible && state?.status === 'pending' && state.email_verified ? WAITING_REFRESH_MS : false;
}

/**
 * What the portal says about this phone's registration. The query reads the secret from the secure store at the moment it
 * runs, so the secret is in no key and in no answer; `gcTime: 0` and `persist: false` keep it off the disk and out of memory
 * once nobody watches.
 */
export function useDeviceState(options: { enabled: boolean }) {
  const staffId = useStaffId();
  const visible = useVisible();
  return useApiQuery<DeviceState, CursorPageMeta, DeviceState>(
    deviceKey(),
    async ({ signal }) => ({ data: await fetchMyDevice(await getDeviceSecret(staffId), signal) }),
    {
      enabled: options.enabled,
      gcTime: 0,
      persist: false,
      select: (page) => page.data,
      refetchInterval: (query) => waitingInterval(query.state.data?.data, visible),
    },
  );
}

/** The secret, or a 403 `device_required` the screen reads as "register this phone" (the secret was lost or never saved). */
async function requireSecret(staffId: string | null): Promise<string> {
  const secret = await getDeviceSecret(staffId);
  if (secret === null) {
    throw new ApiError({
      status: 403,
      code: 'forbidden',
      reason: 'device_required',
      message: 'Register this phone for Guest ID first.',
    });
  }
  return secret;
}

const DATA_OPTIONS = { gcTime: 0, persist: false, retry: false } as const;

/** The in-house guests of one day (the website's own rules are applied by the screen). Never cached on disk. */
export function useGuests(staffId: string | null, date: string, enabled: boolean) {
  return useApiQuery<Guest[], CursorPageMeta, Guest[]>(
    guestsKey(date),
    async ({ signal }) => ({ data: await fetchGuests(await requireSecret(staffId), date, signal) }),
    { ...DATA_OPTIONS, enabled, select: (page) => page.data },
  );
}

export function useOccupancy(staffId: string | null, date: string, enabled: boolean) {
  return useApiQuery<Occupancy, CursorPageMeta, Occupancy>(
    occupancyKey(date),
    async ({ signal }) => ({ data: await fetchOccupancy(await requireSecret(staffId), date, signal) }),
    { ...DATA_OPTIONS, enabled, select: (page) => page.data },
  );
}

/** The photo records of every day. Asked for only when a guest sheet is first opened. */
export function usePhotoRecords(staffId: string | null, enabled: boolean) {
  return useApiQuery<PhotoRecord[], CursorPageMeta, PhotoRecord[]>(
    photosKey(),
    async ({ signal }) => ({ data: await fetchPhotoRecords(await requireSecret(staffId), signal) }),
    { ...DATA_OPTIONS, enabled, select: (page) => page.data },
  );
}

/**
 * Removes every guest answer from memory when the calling screen unmounts. With `gcTime: 0` an unobserved query goes at once;
 * this also covers answers that are still observed by a sheet at that moment.
 */
export function useDropGuestDataOnUnmount(): void {
  const client = useQueryClient();
  useEffect(
    () => () => {
      client.removeQueries({ queryKey: [...DATA_ROOT] });
    },
    [client],
  );
}

/**
 * When a data call is refused because of the phone's registration (403 `device_required`, `device_pending`,
 * `device_revoked`), tells the device state, so that the gate returns to the matching screen at once.
 */
export function useReturnOnRefusal(...errors: unknown[]): void {
  const client = useQueryClient();
  const refusal = errors.map(refusalOf).find((value) => value !== null) ?? null;
  useEffect(() => {
    if (refusal === null) return;
    client.setQueryData(deviceKey(), (previous: { data: DeviceState; meta: object } | undefined) => ({
      data: stateAfterRefusal(refusal, previous?.data),
      meta: {},
    }));
  }, [client, refusal]);
}
