import { defineModule } from '@/lib/modules';

import { overviewNoticeKeys } from './keys';

/**
 * Accommodation (ACC-01 to ACC-13): the staff housing manager. Blocks and rooms, who lives where, the weekly room captains,
 * flags, room photos, new rooms and the Excel export, for the people who hold `accommodation.access` (Admin, HR HOD and the
 * people HR has granted it to). My Room (ACC-14) is another module.
 *
 * This module holds where people live, so nothing is written to the disk (`persist: false`) and every change needs a
 * connection: the server answers each one with the room as it is now, and the screen takes the room from that answer.
 *
 * A notice about a room (a change made on the website, by the weekly rotation or on another phone) refreshes the overview. The
 * website's page opens the screen, on the block of its `?tab=` when it names one (`/accommodation?tab=B`); the screen falls back
 * to the first block when the server does not list that one.
 */

/** The app route for the website's page. `params.tab` is the block the website's page is open on. */
function websiteRoute(params: Record<string, string>): string {
  const tab = typeof params.tab === 'string' ? params.tab.trim() : '';
  return tab === '' ? '/m/accommodation' : `/m/accommodation?block=${encodeURIComponent(tab)}`;
}

export default defineModule({
  id: 'accommodation',
  title: 'Accommodation',
  icon: 'building',
  group: 'people',
  order: 40,
  entry: '/m/accommodation',
  menuCap: 'accommodation.menu',
  keywords: ['accommodation', 'housing', 'rooms', 'beds', 'block', 'captain', 'staff room', 'allocation'],
  persist: false,
  onNotice: () => overviewNoticeKeys(),
  links: [{ web: '/accommodation', app: websiteRoute }],
});
