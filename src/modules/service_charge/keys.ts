import type { QueryKey } from '@tanstack/react-query';

import { keys, type ModuleQueryKey } from '@/lib/query';

/**
 * The capability keys of the Service charge module (wave C plan section 11). `ServiceChargeCapabilities` on the portal grants the
 * first to everybody who is signed in, the second to the people who may record the months, and the third while either More-sheet
 * switch is on. Every v1 route checks the same rule itself: the app only hides what the person may not do.
 */

/** May open the screen. Everybody who is signed in. */
export const ACCESS_CAP = 'service_charge.access';
/** May record the months: the `service_charge_admin` flag, or the role Admin or Super Admin. */
export const MANAGE_CAP = 'service_charge.manage';

/**
 * The query keys of the Service charge module. Every key starts with the module id (plan section 9.4):
 *
 *   ['service_charge', 'list']           GET /service-charge: the last six months, the latest, this month and the manage rule
 *   ['service_charge', 'current']        GET /service-charge/current: the first paint of the hero amount
 *   ['service_charge', 'manage', page]   GET /admin/service-charge?page=: one page of the manager's month list
 *
 * The amounts are the same for every staff member and hold nothing personal, so they are written to the disk like any other module's
 * data (`persist: true` in the manifest) and can be read without a connection.
 */
export const serviceChargeKeys = keys('service_charge');

/** The last six months, the latest amount, this month and whether the person may manage. */
export function listKey(): ModuleQueryKey {
  return serviceChargeKeys.list();
}

/** The newest amount, for the hero while the list loads. */
export function currentKey(): ModuleQueryKey {
  return serviceChargeKeys.custom('current');
}

/** One page of the manage list, numbered from 1. */
export function manageKey(page: number): ModuleQueryKey {
  return serviceChargeKeys.custom('manage', page);
}

/** Matches every page of the manage list. */
export function manageRoot(): ModuleQueryKey {
  return serviceChargeKeys.custom('manage');
}

/**
 * Home's summary (GET /home). It is another module's key, named here because this module feeds it: the service charge card and the
 * quick-action tile are drawn from it (wave-A.md section 2.5).
 */
export const HOME_SUMMARY_KEY: QueryKey = ['home', 'summary'];

/**
 * What a change notice about a charge makes stale: the list, the first paint, every page of the manage list, and Home.
 *
 * The Inbox counts are not named. A save whose amount is new or changed sends every staff member a notification, and that
 * notification makes the counts stale through its own notice of the `notification` module (the portal's notification service
 * emits it). A save that only changes the notes, and a delete, send nothing, so naming the counts here would read them again for
 * no reason.
 */
export function serviceChargeNoticeKeys(): QueryKey[] {
  return [listKey(), currentKey(), manageRoot(), [...HOME_SUMMARY_KEY]];
}
