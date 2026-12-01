import type { QueryKey } from '@tanstack/react-query';

import type { ChangeNotice } from '@/lib/modules';
import { keys, type ModuleQueryKey } from '@/lib/query';

/**
 * The query keys of the housekeeping module. Every key starts with `hk` (plan section 9.4). The attendant side (this task) owns
 * the first three; the Minibar and Admin tasks add their own under `minibar` and `admin`, and the manifest's `onNotice` already
 * maps the notices to those two roots, so they never have to edit this file.
 *
 *   ['hk', 'rooms', remind]      My rooms: the service window, the allocated rooms with their visits and notes, the catalog
 *   ['hk', 'notes', roomNo]      the notes of the board day (read again every minute while a card is open)
 *   ['hk', 'visits']             reserved for the light 30 second visits read (GET /housekeeping/visits), not used by the screens
 *   ['hk', 'minibar', ...]       the Minibar boards (C-APP-HK-02)
 *   ['hk', 'admin', ...]         the admin boards (C-APP-HK-03)
 */
export const hkKeys = keys('hk');

/** Matches every My rooms query, whatever `remind` it was opened with. */
export const ROOMS_ROOT = hkKeys.custom('rooms');
export const NOTES_ROOT = hkKeys.custom('notes');
export const MINIBAR_ROOT = hkKeys.custom('minibar');
export const ADMIN_ROOT = hkKeys.custom('admin');

/** `remind` is `morning`, `evening` or null (the page was not opened from a log reminder). */
export function roomsKey(remind: string | null): ModuleQueryKey {
  return hkKeys.custom('rooms', remind);
}

export function notesKey(roomNo: string): ModuleQueryKey {
  return hkKeys.custom('notes', roomNo);
}

/** What a change of the Admin Home's housekeeping card (done of total) and the Inbox counts moves. */
const HOME_SUMMARY = keys('home').custom('summary');

/**
 * A notice of module `hk` (the entities `visit`, `note` and `minibar`):
 *
 *   visit    -> My rooms, the admin boards and Home's summary (the Admin Home's housekeeping card counts the visits)
 *   note     -> the notes of the rooms (notes written on the TV board cannot notify; the open card reads them every minute)
 *   minibar  -> the Minibar boards
 *
 * Anything else (a list-wide `closed` or an entity the app does not know yet) makes the whole module stale.
 */
export function hkNoticeKeys(notice: ChangeNotice): QueryKey[] {
  switch (notice.entity) {
    case 'visit':
      return [ROOMS_ROOT, ADMIN_ROOT, HOME_SUMMARY];
    case 'note':
      return [NOTES_ROOT];
    case 'minibar':
      return [MINIBAR_ROOT];
    default:
      return [hkKeys.all()];
  }
}
