import { defineModule } from '@/lib/modules';

import { devicesListKey } from './keys';

/**
 * Guest ID devices (GID-07 to GID-10, wave D section 5.7): the Admin's list of phones that asked for Guest ID, with Approve,
 * Reject and Revoke. Only the Admin roles hold `guest_id_devices.access`; the Guest ID module links here by route.
 *
 * The list holds names and departments of staff and is never written to the disk (`persist: false`); the screens block
 * screenshots. A notice about a device (a person registered or verified a phone, or another Admin acted) refreshes the list.
 */
export default defineModule({
  id: 'guest_id_devices',
  title: 'Guest ID devices',
  icon: 'tablet',
  group: 'admin',
  order: 65,
  entry: '/m/guest_id_devices',
  menuCap: 'guest_id_devices.menu',
  keywords: ['guest id', 'devices', 'phones', 'approve', 'reject', 'revoke', 'passport'],
  persist: false,
  onNotice: () => [devicesListKey()],
  links: [{ web: '/admin/guestid/devices', app: () => '/m/guest_id_devices' }],
});
