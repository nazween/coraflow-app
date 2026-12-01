import { defineModule } from '@/lib/modules';

import { NotificationsSection } from './components/NotificationsSection';
import { UNREAD_COUNT_KEY } from './keys';
import { notificationOutbox } from './outbox';
import { InboxScreen } from './screens/InboxScreen';
// Registers the wipe hook that clears the app icon badge after every sign-out, 401 wipe and End shift. The module is loaded when
// the app starts (the generated list imports every manifest), so the hook exists before anybody signs in.
import './badge';

/**
 * Notifications and the Inbox tab (NOTIF-01 to NOTIF-04, wave A plan 3.3). The module has the Inbox tab and no launcher tile:
 * `menuCap` is its own `notification.menu`, a key the server never grants, so it never reaches the Apps screen.
 *
 * It is also the host of the Inbox sections: the tab's `InboxScreen` draws every section the registry offers for the person
 * (`registry.inboxSections`), in registry order. This module declares the Notifications one. It sorts last (group `admin`, a
 * high `order`; neither is shown anywhere) so that Wave B's Approvals and Tasks come above it and Notifications ends the Inbox.
 *
 * Change notices: any `notification` notice (a new notification, a read made on another device or on the website) refreshes
 * the list and the counts. Modules whose change alters something that waits on a person return `['notification', 'counts']`
 * from their own `onNotice`.
 */
export default defineModule({
  id: 'notification',
  title: 'Notifications',
  icon: 'bell',
  group: 'admin',
  order: 900,
  entry: '/(tabs)/inbox',
  menuCap: 'notification.menu',
  tab: { slot: 'inbox', component: InboxScreen },
  inbox: {
    title: 'Notifications',
    cap: 'notification.access',
    count: (counts) => counts.counts[UNREAD_COUNT_KEY] ?? 0,
    component: NotificationsSection,
  },
  links: [{ web: '/notifications', app: () => '/(tabs)/inbox' }],
  onNotice: () => [
    ['notification', 'list'],
    ['notification', 'counts'],
  ],
  outbox: notificationOutbox,
  persist: true,
});
