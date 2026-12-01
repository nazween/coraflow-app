import { defineModule } from '@/lib/modules';

import { settingsNoticeKeys } from './core/keys';

/**
 * Settings (SET-01 to SET-26), the Admin's company settings: the top list and General, Calendar, Security, Gate pass flow,
 * Branding, Mobile menu and Scraper (D-APP-10), beside Notifications and Email authentication (D-APP-11) and Permissions
 * (D-APP-12). The tile is for role Admin (`settings.menu`); every screen needs `settings.access` (Admin or Super Admin).
 *
 * A `settings` notice means some setting changed somewhere (the website, another phone), so every mounted query of this
 * module is refreshed, and so is the Feed settings module, whose screens the same notice covers. Reads nobody is looking at
 * refresh when they are next opened.
 */
export default defineModule({
  id: 'settings',
  title: 'Settings',
  icon: 'gear',
  group: 'admin',
  order: 90,
  entry: '/m/settings',
  menuCap: 'settings.menu',
  keywords: ['settings', 'company', 'calendar', 'branding', 'security', 'gate pass', 'mobile menu', 'scraper', 'permissions', 'admin'],
  onNotice: () => settingsNoticeKeys(),
  // The website's pages open the app's screens: the settings page, the notification page and the permissions page.
  links: [
    { web: '/company/settings/page', app: () => '/m/settings' },
    { web: '/admin/notification-settings', app: () => '/m/settings/notifications' },
    { web: '/admin/permission-management', app: () => '/m/settings/permissions' },
  ],
});
