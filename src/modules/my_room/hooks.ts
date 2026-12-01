/**
 * The room as a query on `['my_room', 'detail', 'me']`. `query.data?.data` is the `MyRoom`, or null for a person without a room.
 *
 * It is read when the screen opens, and again every time the screen opens: the copy is always treated as old (`staleTime` 0),
 * because one change on the website sends no notice (the website's "Remove captain" is a plain query update), and because a
 * tap on an accommodation push opens this screen and must show what the push is about. The saved copy stays on screen meanwhile,
 * so the screen never blinks. It is also read when the screen comes back into focus and when the app returns to the foreground
 * (`useLiveQuery` of the operations kit, and the query client's own focus rule), and on a change notice through the manifest's
 * `onNotice`. Never on a timer: nothing here changes by itself.
 *
 * The query is persisted with the module, so the room reads offline from the last copy. Pass `enabled: false` to hold the read
 * back, for example without the capability.
 */
import { useLiveQuery } from '@/features/opskit';
import type { ApiMeta } from '@/lib/api';
import type { ApiPage } from '@/lib/query';

import { fetchMyRoom } from './api';
import { MY_ROOM_KEY } from './keys';
import type { MyRoom } from './types';

export function useMyRoom(options: { enabled?: boolean } = {}) {
  return useLiveQuery<MyRoom | null, ApiMeta, ApiPage<MyRoom | null>, Error>(MY_ROOM_KEY, ({ signal }) => fetchMyRoom(signal), {
    staleTime: 0,
    enabled: options.enabled ?? true,
  });
}
