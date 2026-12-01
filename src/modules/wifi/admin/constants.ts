/**
 * The fixed numbers and names of the approver side of WiFi access (task A-APP-51), in one place so that a change is one edit.
 */
import { UNDO_WINDOW_MS } from '@/ui';

/** The capability of the one account that may approve device requests and look up other people's codes. */
export const WIFI_ADMIN_CAP = 'wifi.admin';

/**
 * How long an approval or a rejection waits on the phone before it is sent, so that the person can take it back with Undo
 * (wave A plan D15; the owner may still say no, master plan risk 13). The gateway can raise a device limit but not lower it, so
 * an approval cannot be taken back once it has been sent. Set this to 0 and both go out at once, with no Undo on the toast.
 */
export const WIFI_UNDO_MS: number = UNDO_WINDOW_MS;

/** The two outbox kinds (declared in the module manifest). */
export const REQUEST_APPROVE_KIND = 'request_approve';
export const REQUEST_REJECT_KIND = 'request_reject';

/** How long the search waits after the last key before it asks the server. */
export const SEARCH_DEBOUNCE_MS = 300;

/** The server answers at most this many rows of the staff WiFi codes list. */
export const CODE_LIST_LIMIT = 50;

/** The routes of the approver screens. */
export const REQUESTS_ROUTE = '/m/wifi/requests';
export const CODES_ROUTE = '/m/wifi/admin';
export const USER_ROUTE = '/m/wifi/admin/user';
