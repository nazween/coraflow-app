import { defineModule } from '@/lib/modules';

import { deviceKey } from './keys';

/**
 * Guest ID (GID-01 to GID-06, wave D section 5.7): the people in the house, the occupancy and the passport and ID photos of
 * the guests, for the people who hold the permission, on a phone an Admin has approved.
 *
 * Guest data is never written to the disk (`persist: false`; the queries also use `gcTime: 0`), screenshots are blocked and the
 * screen is covered while the app is not active. The phone's registration (consent, e-mailed code, approval) is part of the
 * same module: the entry screen shows the step the phone is in.
 *
 * A notice about a device (`registered`, `verified`, `approved`, `rejected`, `revoked`, `removed`) goes to the owner: it
 * refreshes the state of the phone, so the Waiting screen moves on at once. The two websites paths open the entry screen.
 */
export default defineModule({
  id: 'guest_id',
  title: 'Guest ID',
  icon: 'idcard',
  group: 'admin',
  order: 60,
  entry: '/m/guest_id',
  menuCap: 'guest_id.menu',
  keywords: ['guest', 'guests', 'passport', 'in-house', 'room', 'vip', 'occupancy', 'photo'],
  persist: false,
  onNotice: () => [deviceKey()],
  links: [
    { web: '/guestid', app: () => '/m/guest_id' },
    { web: '/guestid/device', app: () => '/m/guest_id' },
  ],
});
