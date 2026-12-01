import { defineModule } from '@/lib/modules';

import { myRoomNoticeKeys } from './keys';

/**
 * My Room (wave C plan section 9, parity row ACC-14): every staff member's own room. Read only: the room, this week's captain,
 * the roommates and the room's photos. HR allocates rooms and the captains rotate weekly on the portal; the app shows the result.
 *
 * `my_room.access` is granted to everybody who is signed in, and `my_room.menu` follows the website's `mobile_menu.my_room`
 * switch, so the launcher tile is shown or hidden from the Mobile menu settings. The room is saved on the phone (`persist: true`)
 * so it reads offline.
 *
 * A change notice of the module (`my_room` / `room`) reads the room again and makes Home's summary stale: Home draws its own
 * My room card and tile from the server's answer and opens `/m/my_room`. The quick action's key is exactly `my_room`, the
 * website's quick-action id, because the saved order of Home tiles uses it.
 *
 * The pushes of the website (`accommodation_assigned`, `accommodation_leader`, `accommodation_removed`) open `/m/my_room`, and
 * so does its page `/my-room`.
 */
export default defineModule({
  id: 'my_room',
  title: 'My Room',
  icon: 'bed',
  group: 'everyday',
  order: 44,
  entry: '/m/my_room',
  menuCap: 'my_room.menu',
  keywords: ['room', 'accommodation', 'staff room', 'housing', 'block', 'captain', 'roommates', 'bed'],
  persist: true,
  onNotice: myRoomNoticeKeys,
  quickAction: { key: 'my_room', cap: 'my_room.access', route: '/m/my_room' },
  links: [{ web: '/my-room', app: () => '/m/my_room' }],
});
