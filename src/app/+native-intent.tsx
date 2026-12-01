import { redirectIncomingLink } from '@/features/shell/nativeIntent';

/**
 * Every link the operating system hands to the app (universal links, coraflow:// links, the Google sign-in callback) goes
 * through resolveLink first: the route to open when the person is signed in, a pending link otherwise, nothing for the sign-in
 * callback. Returning null makes expo-router stay where it is. See src/features/shell/nativeIntent.ts.
 */
export function redirectSystemPath(event: { path: string; initial: boolean }): string | null {
  return redirectIncomingLink(event);
}
