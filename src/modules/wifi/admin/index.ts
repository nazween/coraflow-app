/**
 * The approver side of WiFi access (task A-APP-51). What other code may take from it:
 *
 *   WifiAdminUserCard   one person's WiFi code, status, devices and the reset and MAC-lock actions; the employee profile of a later
 *                       wave embeds it with `<WifiAdminUserCard staffId="..." />` (it draws nothing for a person without wifi.admin)
 *   UserCodeScreen, CodesSearchScreen, WifiRequestsScreen   the three screens (their route files are thin)
 *   WIFI_UNDO_MS        how long an approval waits for Undo (0 sends at once)
 */
export { WifiAdminUserCard, WifiAdminUserCardSkeleton, type WifiAdminUserCardProps } from './WifiAdminUserCard';
export { UserCodeScreen, type UserCodeScreenProps } from './UserCodeScreen';
export { CodesSearchScreen } from './CodesSearchScreen';
export { WifiRequestsScreen } from './WifiRequestsScreen';
export { wifiAdminKeys } from './keys';
export { REQUESTS_ROUTE, CODES_ROUTE, USER_ROUTE, WIFI_ADMIN_CAP, WIFI_UNDO_MS } from './constants';
export type { AdminCodeRow, AdminUserCode, WifiPerson, WifiRequest } from './types';
