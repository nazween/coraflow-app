import type { IconName } from '@/ui';

/**
 * The icon of a notification, chosen by the start of its server type (`exit_pass_approved`, `feed_post`, `wifi_code_ready`).
 * The first prefix that matches wins; anything else gets the bell. Every name is in the icon set (src/ui/Icon).
 *
 * The prefixes follow the portal's own type families (`LegacyNotificationUrl`), so a type the app does not list still falls
 * back to the bell instead of a wrong picture.
 */
const PREFIX_ICONS: readonly (readonly [prefix: string, icon: IconName])[] = [
  ['exit_pass', 'exit'],
  ['gate_pass', 'gate'],
  ['task', 'tasks'],
  ['feed', 'feed'],
  ['event', 'ticket'],
  ['entertainment', 'ticket'],
  ['trip', 'boat'],
  ['buggy', 'buggy'],
  ['wifi', 'wifi'],
  ['housekeeping', 'hk'],
  ['hk', 'hk'],
  ['accommodation', 'bed'],
  ['city_ledger', 'book'],
  ['service_charge', 'coins'],
  ['attendance', 'calcheck'],
  ['guestid', 'idcard'],
];

export const DEFAULT_TYPE_ICON: IconName = 'bell';

/** Lower case, with dashes and spaces as underscores, so `Exit-Pass_Approved` and `exit_pass_approved` match alike. */
function normalize(type: string | null | undefined): string {
  return typeof type === 'string' ? type.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
}

export function typeIcon(type: string | null | undefined): IconName {
  const value = normalize(type);
  if (value === '') return DEFAULT_TYPE_ICON;
  for (const [prefix, icon] of PREFIX_ICONS) {
    // A short prefix (`hk`, `task`, `feed`, `trip`, `wifi`) must be a whole word at the start (`hk_log`, `task_assigned`), so
    // that `feedback` or `tripod` do not pick it up. A longer one is distinctive enough to match as it is (`guestid...`).
    if (value === prefix || value.startsWith(`${prefix}_`) || (prefix.length > 4 && value.startsWith(prefix))) return icon;
  }
  return DEFAULT_TYPE_ICON;
}
