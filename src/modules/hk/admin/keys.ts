import { canonicalId, type DetailId, type ModuleQueryKey } from '@/lib/query';

import { hkKeys } from '../keys';

import type { ReportKind, ReportRange, Slot } from './schemas';

/**
 * The query keys of the housekeeping admin side. Every one is `['hk', 'admin', ...]`: the root the module's manifest
 * (`hkNoticeKeys` in the core's keys.ts, which this task never edits) makes stale on a visit notice, so a visit that was
 * changed, reset or logged elsewhere is read again on every admin board that is open. The Minibar's keys sit under
 * `['hk', 'minibar', ...]` and are not touched by these.
 *
 *   ['hk', 'admin', 'dashboard', date | null]        the dashboard of one day (null: the service day, the server decides)
 *   ['hk', 'admin', 'rooms']                         the rooms board of the service day
 *   ['hk', 'admin', 'attendants']                    the team and the two reminder cards
 *   ['hk', 'admin', 'gateway']                       the WhatsApp gateway state
 *   ['hk', 'admin', 'visit', id]                     one visit editor
 *   ['hk', 'admin', 'log-status', date | null, slot | null]
 *   ['hk', 'admin', 'reports', kind, [from, to, room]]
 */
export function adminRoot(): ModuleQueryKey {
  return hkKeys.custom('admin');
}

export function dashboardKey(date: string | null): ModuleQueryKey {
  return hkKeys.custom('admin', 'dashboard', date);
}

export function roomsKey(): ModuleQueryKey {
  return hkKeys.custom('admin', 'rooms');
}

export function attendantsKey(): ModuleQueryKey {
  return hkKeys.custom('admin', 'attendants');
}

export function gatewayKey(): ModuleQueryKey {
  return hkKeys.custom('admin', 'gateway');
}

/** `id` is the visit's number; a route param ('501') and a number give the same key. */
export function editorKey(id: DetailId): ModuleQueryKey {
  return hkKeys.custom('admin', 'visit', canonicalId(id));
}

export function logStatusKey(date: string | null, slot: Slot | null): ModuleQueryKey {
  return hkKeys.custom('admin', 'log-status', date, slot);
}

export function reportKey(kind: ReportKind, range: ReportRange): ModuleQueryKey {
  return hkKeys.custom('admin', 'reports', kind, [range.from, range.to, range.room]);
}
