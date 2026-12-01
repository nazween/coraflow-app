import { defineModule } from '@/lib/modules';

import { hkNoticeKeys } from './keys';
import { hkOutbox } from './outbox';

/**
 * Housekeeping (wave C plan section 4, parity rows HK-01 to HK-23). This file is the whole module's manifest, written once by the core
 * task (C-APP-HK-01, the attendant's My rooms); the Minibar (C-APP-HK-02) and Admin (C-APP-HK-03) tasks add sub-folders and routes and
 * never edit it.
 *
 * `/m/hk` is a router by capability (see `rooms/HkEntryScreen`): `hk.admin` goes on to `/m/hk/admin`, `hk.minibar_attendant` to
 * `/m/hk/minibar`, anyone else with `hk.attendant` sees My rooms, and a person with none of the three sees the "no access" state. Home's
 * Admin housekeeping card is drawn by the Home module from the server's answer and opens `/m/hk`.
 *
 * A notice of `hk` (entities `visit`, `note`, `minibar`) makes stale: for a visit, My rooms, the admin boards and Home's summary; for a
 * note, the notes of the rooms; for a minibar entry, the Minibar boards. Visits are read again on a notice and when the screen comes
 * back into focus, never on a polling timer; only the room notes (written on the TV board, which cannot notify) are read every minute
 * while a card is open, and My rooms sets one timer for the next change of the service window (16:00, the morning lock, the end of the
 * service day, midnight).
 *
 * Seven outbox kinds: `visit.in`, `visit.out`, `visit.autosave`, `visit.save` and `note.add` (the attendant's, live first: see live.ts),
 * and `minibar.save` and `minibar.second` (the Minibar's, whose screens are the next task's). Rooms, visits, notes and the catalog are
 * cached and persisted, because offline work is the point of this module.
 */
export default defineModule({
  id: 'hk',
  title: 'Housekeeping',
  icon: 'hk',
  group: 'operations',
  order: 10,
  entry: '/m/hk',
  menuCap: 'hk.menu',
  keywords: ['rooms', 'villa', 'clean', 'cleaning', 'housekeeper', 'attendant', 'minibar', 'turndown', 'service'],
  persist: true,
  onNotice: hkNoticeKeys,
  links: [
    {
      web: '/housekeeping',
      // A log reminder opens the page with ?remind=morning|evening: My rooms shows the reminder.
      app: (params) => (params.remind === 'morning' || params.remind === 'evening' ? `/m/hk?remind=${params.remind}` : '/m/hk'),
    },
    { web: '/housekeeping/minibar', app: () => '/m/hk/minibar' },
    { web: '/housekeeping/admin', app: () => '/m/hk/admin' },
    {
      web: '/housekeeping/admin/log-status',
      app: (params) => {
        const query: string[] = [];
        if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) query.push(`date=${params.date}`);
        if (params.slot === 'morning' || params.slot === 'evening') query.push(`slot=${params.slot}`);
        return `/m/hk/admin/log-status${query.length > 0 ? `?${query.join('&')}` : ''}`;
      },
    },
  ],
  outbox: hkOutbox,
});
