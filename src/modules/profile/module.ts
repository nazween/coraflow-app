import { defineModule } from '@/lib/modules';

import { profileNoticeKeys } from './keys';
import { MeScreen } from './screens/MeScreen';

/**
 * Profile (PROF-01 to PROF-07, AUTH-11, AUTH-17, AUTH-19; wave A plan 3.4): the Me tab and the full profile behind it.
 *
 * The module fills the `me` tab and has no tile in the launcher: the Me tab is the profile. `profile.menu` is never granted by the
 * server, which is how the registry keeps it out of Apps (the manifest still needs its `<id>.menu` key, `entry` is the tab's own
 * route). Its screens are `/m/profile` (the full profile), `/m/profile/password` and, from task A-APP-41, `/m/profile/security`.
 *
 * A notice about the profile (`me` after a write on another phone or on the website, or `profile`) refreshes the cached profile; the
 * shell reads `/me` again for a `me` notice by itself. The website's two pages open the app's screens.
 */
export default defineModule({
  id: 'profile',
  title: 'Profile',
  icon: 'me',
  group: 'everyday',
  order: 100,
  entry: '/(tabs)/me',
  menuCap: 'profile.menu',
  keywords: ['profile', 'me', 'account', 'password', 'photo', 'phone', 'email', 'sign out'],
  tab: { slot: 'me', component: MeScreen },
  onNotice: () => profileNoticeKeys(),
  links: [
    { web: '/profile_user', app: () => '/m/profile' },
    { web: '/change/password', app: () => '/m/profile/password' },
  ],
});
