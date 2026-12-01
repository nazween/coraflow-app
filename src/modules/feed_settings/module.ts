import { defineModule } from '@/lib/modules';

import { feedSettingsKeys } from './keys';

/**
 * Feed settings (FSET-01 to FSET-12): review sources, review cards, reactions, the sync interval, Instagram, imgbb and the
 * Google Reviews scraper, for Admins. It is reached from Settings > Feed by route (`/m/feed_settings`); `menuCap` is
 * `feed_settings.menu`, a key the server never grants, so the module has no launcher tile.
 *
 * Every query key starts with "feed_settings". The server announces a change to these settings as a `settings` notice,
 * and the settings module's notice handler (D-APP-10) refreshes this module's keys when one arrives. A notice for this
 * module's own id, should one ever be sent, refreshes all of them too.
 */
export default defineModule({
  id: 'feed_settings',
  title: 'Feed settings',
  icon: 'feed',
  group: 'admin',
  order: 80,
  entry: '/m/feed_settings',
  menuCap: 'feed_settings.menu',
  keywords: ['feed', 'reviews', 'tripadvisor', 'google', 'booking', 'instagram', 'reactions', 'likes', 'imgbb'],
  onNotice: () => [feedSettingsKeys.all()],
  links: [{ web: '/admin/feed-settings', app: () => '/m/feed_settings' }],
});
