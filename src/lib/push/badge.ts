import { resolveDeps } from './native';
import type { PushDeps } from './types';

/** A count the badge can show: a whole number, never below 0, and not absurdly large. */
export function normalizeBadge(count: unknown): number {
  if (typeof count !== 'number' || !Number.isFinite(count)) return 0;
  return Math.min(99_999, Math.max(0, Math.floor(count)));
}

/**
 * Sets the number on the app icon (the unread count). Resolves true when the system took it; false when it
 * refused (no permission, or a launcher without badges) or failed. Never throws.
 */
export async function setBadge(count: number, overrides?: Partial<PushDeps>): Promise<boolean> {
  const deps = resolveDeps(overrides);
  try {
    return (await deps.notifications.setBadgeCount(normalizeBadge(count))) === true;
  } catch {
    return false;
  }
}

/** Takes the number off the icon. Sign-out does this (unregisterForPush calls it). */
export function clearBadge(overrides?: Partial<PushDeps>): Promise<boolean> {
  return setBadge(0, overrides);
}
