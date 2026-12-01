import { keys } from '@/lib/query';

/**
 * The query keys of the Guest ID devices module. Every key starts with `guest_id_devices` (plan section 9.4):
 *
 *   ['guest_id_devices', 'list']     every device of every person (the Admin list, sections are made on the phone)
 */
export const guestIdDevicesKeys = keys('guest_id_devices');

/** The one list query. */
export function devicesListKey() {
  return guestIdDevicesKeys.list();
}
