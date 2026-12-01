import { defineModule } from '@/lib/modules';

/**
 * Activity logs (LOG-01 to LOG-03): the user activity log (who was updated or deleted), the sign-in log, and the activity
 * trail of one trip, event or attendance sheet. All read only, for Admins.
 *
 * There is no launcher tile. `activity_log.menu` is a key the server never grants, so the registry never shows the module
 * in the Apps tab; the screens are opened by route (`/m/activity_log`, from Settings). The trail screen,
 * `/m/activity_log/trail/<type>/<id>`, is reached by route only and needs no entry point (decision D22).
 *
 * The logs hold names, email addresses and phone numbers, so `persist: false` keeps every query of the module off the
 * disk and every screen blocks screenshots. Nothing is written, queued or pushed, so there is no outbox and no notice.
 */
export default defineModule({
  id: 'activity_log',
  title: 'Activity log',
  icon: 'history',
  group: 'admin',
  order: 100,
  entry: '/m/activity_log',
  menuCap: 'activity_log.menu',
  keywords: ['activity', 'log', 'audit', 'sign-in', 'logins', 'history', 'trail'],
  persist: false,
  // No notice names this module, so nothing is made stale by one.
  onNotice: () => [],
  // The website's two log pages open the two screens.
  links: [
    { web: '/activity/log', app: () => '/m/activity_log/users' },
    { web: '/activity/login/logout', app: () => '/m/activity_log/signins' },
  ],
});
