import type { QueryKey } from '@tanstack/react-query';

import { keys, type ModuleQueryKey } from '@/lib/query';

/**
 * The query keys of the My Room module. Every key starts with `my_room` (plan section 9.4). The module holds one thing, the
 * signed-in person's own room, and it is stored as the module's one detail:
 *
 *   ['my_room', 'detail', 'me']   the mapped answer of GET /me/room (wave C plan section 9, parity row ACC-14)
 *
 * The room is saved on the phone (`persist: true`), so it reads offline.
 */
export const myRoomKeys = keys('my_room');

/** What the server grants everybody who is signed in: the key that opens the screen and offers the quick action. */
export const MY_ROOM_ACCESS_CAP = 'my_room.access';

/** The screen of the module: what Home's My room tile opens and where the accommodation pushes land. */
export const MY_ROOM_ROUTE = '/m/my_room';

/** What GET /me/room is stored under. */
export const MY_ROOM_KEY: ModuleQueryKey = myRoomKeys.detail('me');

/** Matches the room whatever id it is stored under. */
export const ROOM_ROOT: QueryKey = ['my_room', 'detail'];

/** Home's summary: its My room card and tile show this room. */
export const HOME_SUMMARY: QueryKey = ['home', 'summary'];

/**
 * Which queries a change notice of module `my_room` makes stale (the entity is always `room`; a manager's change on the website,
 * the weekly rotation and a photo all arrive as one): the room on screen and Home's summary (wave-A.md section 2.5).
 *
 * The Inbox counts are not touched: a room never waits on a person.
 */
export function myRoomNoticeKeys(): QueryKey[] {
  return [ROOM_ROOT, HOME_SUMMARY];
}
