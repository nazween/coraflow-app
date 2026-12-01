/**
 * The fixed numbers and choices of the WiFi access module, in one place so that a change is one edit.
 *
 * The owner's decision (ADDITIONS.md "Owner decisions applied" (b), wave A plan D14): the code starts hidden when the screen
 * opens, as ten dots so that its length is not given away. Copy still works while it is hidden. To go back to "shown when the
 * screen opens", change WIFI_CODE_STARTS_HIDDEN and nothing else.
 */

/** The code is hidden (ten dots) each time the WiFi screen or the Home sheet opens. After a reset or "Create my code" the new code is shown. */
export const WIFI_CODE_STARTS_HIDDEN = true;

/** How many dots stand for a hidden code. Always ten, so that the length of the code is not given away. */
export const HIDDEN_DOTS = 10;

/** The dots themselves (bullets). */
export const MASKED_CODE = '•'.repeat(HIDDEN_DOTS);

/** The name of the resort network, as the mockup's subtitle shows it. */
export const NETWORK_NAME = 'Freedom';

/** While the screen is focused the devices are asked for again this often (wave A plan 3.5, "Refresh"). */
export const REFRESH_MS = 60_000;

/** While a reset is being applied (status pending_sync) the screen asks this often... */
export const PENDING_REFRESH_MS = 5_000;

/** ...for at most this long. After that it falls back to the normal rate and says the reset is taking longer. */
export const PENDING_WINDOW_MS = 120_000;

/** "Copy code" reads "Copied" for this long (the mockup's 1.3 s). */
export const COPIED_MS = 1_300;

/** The secure-store copy of the code is written again at most this often while the code does not change. */
export const SAVE_REFRESH_MS = 300_000;

/** The reason of a device request: 5 to 500 characters (the website's own rule). */
export const MIN_REASON_LENGTH = 5;
export const MAX_REASON_LENGTH = 500;

/** The module id and its permission keys. */
export const WIFI_MODULE = 'wifi';
export const WIFI_ACCESS_CAP = 'wifi.access';
