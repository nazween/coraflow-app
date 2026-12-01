import { defineModule } from '@/lib/modules';

import { signinAdminNoticeKeys } from './keys';

/**
 * Sign-in methods (SIGN-01 to SIGN-06): the sysadmin account's view of one employee's PIN, passkeys, Google and Apple,
 * with Reset, Remove and Disconnect.
 *
 * There is no launcher tile. `signin_admin.menu` is a key the server never grants, so the registry never shows the
 * module in the Apps tab; the screen is opened from an employee's profile by route (`/m/signin_admin/<users.id>`). The
 * index route only explains that.
 *
 * It is HR data about one person's sign-in, so `persist: false` keeps every query of the module off the disk, and the
 * screen blocks screenshots.
 */
export default defineModule({
  id: 'signin_admin',
  title: 'Sign-in methods',
  icon: 'key',
  group: 'admin',
  order: 70,
  entry: '/m/signin_admin',
  menuCap: 'signin_admin.menu',
  keywords: ['sign-in', 'signin', 'pin', 'passkey', 'google', 'apple'],
  persist: false,
  onNotice: (notice) => signinAdminNoticeKeys(notice.id),
});
