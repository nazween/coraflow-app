import { keys } from '@/lib/query';

/**
 * The query keys of the Guest ID module. Every key starts with `guest_id` (plan section 9.4):
 *
 *   ['guest_id', 'device']                         what this phone's registration says (status only, no secret)
 *   ['guest_id', 'data', 'guests', date]           the in-house guests of one day
 *   ['guest_id', 'data', 'occupancy', date]        the occupancy of one day
 *   ['guest_id', 'data', 'photos']                 the photo records (all dates, as the website asks)
 *
 * The device secret is never part of a key. Everything under `data` is guest information: it is fetched with
 * `gcTime: 0` and `meta.persist: false`, and the guests screen removes it from memory when it unmounts.
 */
export const guestIdKeys = keys('guest_id');

export const GUEST_ID_MODULE = 'guest_id';

export function deviceKey() {
  return guestIdKeys.custom('device');
}

/** The root of every key that holds guest data, so one call can drop all of it. */
export const DATA_ROOT = ['guest_id', 'data'] as const;

export function guestsKey(date: string) {
  return guestIdKeys.custom('data', 'guests', date);
}

export function occupancyKey(date: string) {
  return guestIdKeys.custom('data', 'occupancy', date);
}

export function photosKey() {
  return guestIdKeys.custom('data', 'photos');
}
