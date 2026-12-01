/**
 * App versions and the store link of the "Update required" screen (parity AUTH-14).
 *
 * The portal sends `min_supported` per platform (GET /settings/app). A phone whose installed version is lower must
 * not go on: the shell shows the update screen and offers no way past it.
 */
import type { AppSettings } from '@/lib/auth';

/** Apple app id of CoraFlow (plan section 1, item 9). */
export const IOS_STORE_URL = 'https://apps.apple.com/app/id6761416127';
/** Android package of CoraFlow (plan section 1, item 9). */
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.coracoramaldives.coraflow';

export function storeUrl(platform: 'ios' | 'android'): string {
  return platform === 'ios' ? IOS_STORE_URL : ANDROID_STORE_URL;
}

/**
 * The numeric parts of a version such as "3.0.1" or "3.0.0-beta.2": the leading run of digits and dots, split at
 * the dots. Anything that is not a version gives null.
 */
function partsOf(version: string | null | undefined): number[] | null {
  if (typeof version !== 'string') return null;
  const match = /^\s*v?(\d+(?:\.\d+)*)/.exec(version);
  if (!match) return null;
  return match[1].split('.').map((part) => Number.parseInt(part, 10));
}

/**
 * Compares two versions part by part, a missing part counting as 0 ("3.0" equals "3.0.0"). Negative when `a` is
 * lower, positive when it is higher. A text that is not a version counts as "0".
 */
export function compareVersions(a: string, b: string): number {
  const left = partsOf(a) ?? [0];
  const right = partsOf(b) ?? [0];
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * True when `current` is lower than the server's minimum. No minimum, or one that is not a version, never blocks:
 * the gate must not lock everybody out because of a typo in a setting.
 */
export function isBelowMinimum(current: string, minimum: string | null | undefined): boolean {
  if (partsOf(minimum) === null) return false;
  return compareVersions(current, minimum as string) < 0;
}

/** The minimum for this platform from the settings, or null when the settings are not known. */
export function minimumFor(settings: Pick<AppSettings, 'min_supported'> | null | undefined, platform: 'ios' | 'android'): string | null {
  return settings?.min_supported?.[platform] ?? null;
}
