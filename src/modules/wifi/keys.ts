import { keys } from '@/lib/query';

/**
 * The query keys of the WiFi module. Every key starts with `wifi` (plan section 9.4):
 *
 *   ['wifi', 'detail']     the signed-in person's own WiFi state: code, devices, resets, request (GET /wifi)
 *   ['wifi', 'requests']   the approver's pending device requests (owned by the approver screens, task A-APP-51)
 *
 * The code is in the first answer, so the whole module is kept off the disk: the manifest says `persist: false` and the query
 * says `persist: false` too.
 */
export const wifiKeys = keys('wifi');

/** What GET /wifi is stored under. */
export function wifiDetailKey() {
  return wifiKeys.custom('detail');
}

/** What the approver's list of pending requests is stored under (read by A-APP-51; here so a notice can name it). */
export function wifiRequestsKey() {
  return wifiKeys.custom('requests');
}

/** Home shows a WiFi row in "Needs you" (pending requests), and the Inbox counts include it: both move with a WiFi notice. */
export function wifiNoticeKeys() {
  return [wifiDetailKey(), wifiRequestsKey(), keys('notification').counts(), keys('home').custom('summary')];
}
