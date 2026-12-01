import { defineModule } from '@/lib/modules';

import { tripNoticeKeys } from './keys';
import { manageOutbox } from './manage/outbox';
import { tripOutbox } from './outbox';
// Plugs part 2's buttons into part 1's two slots (the hub header and the detail's action block) when the module loads.
import './manage/register';

/**
 * Trips (TRIP-01 to TRIP-16, wave B plan 3.3). Part 1 (task B-APP-05): the upcoming trips, one trip, joining and leaving it, and
 * the people on it. Part 2 (task B-APP-06, `manage/`): the manager's list and the history, creating, editing and deleting a trip,
 * managing the people and guests on it (with a people file), the trip desk and the roll call, and the departed and returned marks.
 * Part 2 registers its buttons through `slots.ts` and adds its own outbox kinds and links below.
 *
 * `trip.menu` follows the website's `mobile_menu.trips` switch, so the launcher tile is shown or hidden from the Mobile menu
 * settings. Home's tile `upcoming_trips` opens `/m/trip`, so the manifest declares no `quickAction`. The last list and every trip
 * that was opened are saved on the phone, so they read offline.
 *
 * Change notices: any notice about a trip makes the lists and that trip stale (the default keys), and also Home's summary (Home
 * shows the next trips) and the Feed list (its trip cards follow the trip's seats and status). Nothing here waits on a person, so
 * the Inbox counts are left alone.
 *
 * Outbox kinds: `join` (POST /trips/{id}/join) and `leave` (DELETE /trips/{id}/join); then, from part 2, `create`
 * (POST /trips), `update` (PATCH /trips/{id}), `delete` (DELETE /trips/{id}), `participant_add`
 * (POST /trips/{id}/participants), `participant_remove` (DELETE a person or a guest), `third_party_add`
 * (POST /trips/{id}/participants/third-party), `roll_call` (POST /trips/{id}/roll-call), `departed` and `returned`.
 *
 * Web links: the upcoming trips, and (part 2) the manager's pages `/portal/trips` (manage), `/portal/trips/history` and
 * `/portal/trips/security/view` (the trip desk).
 */
export default defineModule({
  id: 'trip',
  title: 'Trips',
  icon: 'map',
  group: 'everyday',
  order: 50,
  entry: '/m/trip',
  menuCap: 'trip.menu',
  keywords: ['excursion', 'sandbank', 'island'],
  persist: true,
  onNotice: tripNoticeKeys,
  links: [
    { web: '/portal/trips/upcoming', app: () => '/m/trip' },
    { web: '/trips', app: () => '/m/trip' },
    { web: '/portal/trips', app: () => '/m/trip/manage' },
    { web: '/portal/trips/history', app: () => '/m/trip/manage?tab=history' },
    { web: '/portal/trips/security/view', app: () => '/m/trip/security' },
  ],
  outbox: { ...tripOutbox, ...manageOutbox },
});
