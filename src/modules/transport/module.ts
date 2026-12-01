import { defineModule } from '@/lib/modules';

import { transportNoticeKeys } from './keys';
import { transportOutbox } from './outbox';

/**
 * Transport (parity rows TRN-01 to TRN-11, wave C plan section 8): the speed boat log. One month at a time: the fuel in the tank
 * against the tank and its reserve, the totals, the trips and the refuels; a new or edited trip; a refuel; the month close and
 * unlock; the report and its export; and the settings (the price per litre, the average use per hour, the tank, the reserve and the
 * departments). One task owns the whole module (C-APP-TRN-01).
 *
 * It is one tile of the launcher for a person who holds `transport.menu`. Home has no transport card and nothing in the log waits on
 * a person, so there is no `quickAction`, no Inbox section, and a notice never touches Home or the Inbox (wave-A.md section 2.5):
 * it makes the module's own queries stale (`transportNoticeKeys`).
 *
 * Trips are logged at the jetty, where the signal drops, so a new trip and a refuel go through the outbox (`trip.create`,
 * `refuel.create`) and are sent when the phone is back online. Edits, deletes, the month actions and the settings are online only.
 * The trips of the shown month are cached and written to disk (`persist: true`), so the log stays readable with no signal.
 *
 * The website's page `/transport` opens the log; the push routes of the portal lead the same path here.
 */
export default defineModule({
  id: 'transport',
  title: 'Transport',
  icon: 'boat',
  group: 'operations',
  order: 35,
  entry: '/m/transport',
  menuCap: 'transport.menu',
  keywords: ['boat', 'speedboat', 'fuel', 'trip', 'trips', 'refuel', 'tank', 'jetty', 'engine', 'log'],
  persist: true,
  onNotice: transportNoticeKeys,
  links: [{ web: '/transport', app: () => '/m/transport' }],
  outbox: transportOutbox,
});
