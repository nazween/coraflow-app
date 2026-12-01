import { NativeModules } from 'react-native';

/**
 * Removes the cookies the hidden hand-off web view used, so that the old wrapper's portal session does not stay
 * on the phone for nothing.
 *
 * What it can do today, and what it cannot:
 *   - react-native-webview has no cookie API, and the plan installs no cookie package (section 9.1), so this
 *     calls React Native's own Networking.clearCookies when the app has it. By its source, on Android that clears
 *     the cookie jar the web view shares with the whole app, and on iOS it clears NSHTTPCookieStorage, the store
 *     the web view copies its cookies into (sharedCookiesEnabled); it does NOT reach the web view's own
 *     WKWebsiteDataStore, where the old session cookie came from. Not yet confirmed on a phone.
 *   - A cookie that survives is harmless to this app: the hand-off never runs again (it is recorded before it
 *     starts), the API client sends no cookies (credentials "omit"), and no other screen loads the portal in a
 *     web view. The web-mode rollback screen is the exception, and its task must clear web data itself.
 *
 * So on iOS the old session cookie stays in the web view store: an open item for the orchestrator (README.md,
 * "Cookies of the hidden web view", lists the three ways to close it). With a cookie package (for example
 * @react-native-cookies/cookies, whose clearAll(true) also empties the web view store) this function is the only
 * place that would change.
 *
 * Never rejects. Gives up after CLEAR_TIMEOUT_MS so that a callback that never comes cannot hold up the hand-off.
 */

export const CLEAR_TIMEOUT_MS = 2000;

interface NetworkingLike {
  clearCookies?: (done: (cleared?: boolean) => void) => void;
}

export function clearPortalCookies(): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, CLEAR_TIMEOUT_MS);
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    try {
      const networking = (NativeModules as { Networking?: NetworkingLike }).Networking;
      if (typeof networking?.clearCookies !== 'function') {
        finish();
        return;
      }
      networking.clearCookies(finish);
    } catch {
      finish();
    }
  });
}
