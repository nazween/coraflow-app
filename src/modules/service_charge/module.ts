import { defineModule } from '@/lib/modules';

import { serviceChargeNoticeKeys } from './keys';

/**
 * Service charge (SC-01 to SC-05): the monthly service-charge amount every staff member looks for, and the screens where the people
 * who hold `service_charge.manage` record the months. One task owns the whole module.
 *
 * The amounts are the same for every staff member and hold nothing personal, so they are written to the disk like most modules'
 * data (`persist: true`) and can be read without a connection. Saving and deleting a month are online only: this module has no
 * outbox kind, because a save whose amount is new or changed notifies every staff member, and that must happen once, on the server.
 *
 * A notice about a month (saved or deleted on another phone or on the website) makes the list, the first paint and the manage list
 * stale, and Home with them: its service charge card and quick-action tile are drawn from the amount. The notification that a save
 * sends has a notice of its own (module `notification`), so the Inbox counts are not named here.
 *
 * The website's public page opens the screen and the manager's page opens the manage screen; a push for the service charge carries
 * the public page's path and lands on the screen.
 */
export default defineModule({
  id: 'service_charge',
  title: 'Service Charge',
  icon: 'coins',
  group: 'everyday',
  order: 46,
  entry: '/m/service_charge',
  menuCap: 'service_charge.menu',
  keywords: ['service charge', 'charge', 'amount', 'money', 'salary', 'sc'],
  persist: true,
  onNotice: () => serviceChargeNoticeKeys(),
  links: [
    { web: '/service-charge', app: () => '/m/service_charge' },
    { web: '/admin/service-charge', app: () => '/m/service_charge/manage' },
  ],
  quickAction: { key: 'service_charge', cap: 'service_charge.access', route: '/m/service_charge' },
});
