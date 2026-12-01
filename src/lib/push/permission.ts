import { resolveDeps } from './native';
import type { PermissionState, PushDeps } from './types';

/**
 * Where the system permission to show notifications stands, for "Notifications & sounds": `granted`, `denied` (switched off
 * in the phone's Settings) or `undetermined` (the person has never been asked). Reading it never shows a prompt. Answers null
 * when the phone could not say, and never throws.
 */
export async function getPushPermission(overrides?: Partial<PushDeps>): Promise<PermissionState | null> {
  try {
    return await resolveDeps(overrides).notifications.getPermission();
  } catch {
    return null;
  }
}
