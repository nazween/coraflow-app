import { defineModule } from '@/lib/modules';

import { fsmsNoticeKeys } from './keys';
import { fsmsOutbox } from './outbox';

/**
 * Food safety, FSMS (parity rows FSMS-01 to FSMS-10 and FSMS-12 here; the reports, the settings and the access are the second
 * task's). The kitchens' record keeping: the board of one outlet and day (the temperature, cleaning, cooking, buffet and
 * calibration checks that are due, done or missed), an entry form built from the server's form definitions with live checks, a
 * record with its lines and history (submit, verify, send back, reopen), the day log and the monthly sheet.
 *
 * It is one tile of the launcher for a person who holds `fsms.menu`. Home has no food safety card, so there is no `quickAction`.
 *
 * A notice about a line or a record (`fsms/record/...`) makes the boards, records, day logs, sheets and reports stale; a notice about
 * the settings or the access (`fsms/settings`) makes the bootstrap and the two admin lists stale. Neither moves Home or the Inbox:
 * no number of either is made from food safety.
 *
 * The one outbox kind is `entry.save`: kitchens have patchy signal, so a saved line waits on the phone and goes out when the
 * connection is back. Verify, reject, reopen, delete, settings and access are online-only.
 *
 * The web paths map to the screens: `/fsms` to the board, `/fsms/reports` and `/fsms/settings` to the second task's screens.
 */
export default defineModule({
  id: 'fsms',
  title: 'Food safety',
  // The design system has no thermometer or food icon yet: the shield is the nearest (safety).
  icon: 'shield',
  group: 'operations',
  order: 30,
  entry: '/m/fsms',
  menuCap: 'fsms.menu',
  keywords: ['food', 'kitchen', 'temperature', 'haccp', 'fsms', 'chiller', 'hygiene'],
  persist: true,
  onNotice: fsmsNoticeKeys,
  links: [
    { web: '/fsms', app: () => '/m/fsms' },
    { web: '/fsms/reports', app: () => '/m/fsms/reports' },
    { web: '/fsms/settings', app: () => '/m/fsms/settings' },
  ],
  outbox: fsmsOutbox,
});
