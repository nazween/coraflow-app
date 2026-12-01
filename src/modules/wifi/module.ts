import { defineModule } from '@/lib/modules';

import { wifiAdminOutbox } from './admin/outbox';
import { wifiNoticeKeys } from './keys';
// Registers the wipe hook that removes the code kept on this phone after every sign-out, 401 wipe and End shift. The module is
// loaded when the app starts (the generated list imports every manifest), so the hook exists before anybody signs in.
import './codeStore';

/**
 * WiFi access (WIFI-01 to WIFI-04, wave A plan 3.5): the person's own staff WiFi code, the devices using it, sign a device out,
 * ask IT for another device and reset the code. Approving requests and looking up other people's codes belong to the approver
 * screens (task A-APP-51, `admin/`), which add their own routes and the two outbox handlers below to this module.
 *
 * Nothing about the code is written to the disk cache (`persist: false`; the query says so too). On a personal phone the last
 * code is kept in the secure store for the offline screen (codeStore.ts) and removed at sign-out. Any WiFi notice refreshes the
 * person's own state and the approver's list, and moves the Inbox counts and the Home summary (a WiFi row in "Needs you").
 *
 * The outbox kinds `request_approve` and `request_reject` are the approver's two writes (admin/outbox.ts): they wait five seconds on
 * the phone so that the toast's Undo can cancel them, and their handlers fold the request out of the list or put its card back.
 */
export default defineModule({
  id: 'wifi',
  title: 'WiFi access',
  icon: 'wifi',
  group: 'everyday',
  order: 20,
  entry: '/m/wifi',
  menuCap: 'wifi.menu',
  keywords: ['wifi', 'internet', 'code', 'freedom'],
  persist: false,
  onNotice: () => wifiNoticeKeys(),
  links: [{ web: '/wifi', app: () => '/m/wifi' }],
  outbox: wifiAdminOutbox,
});
