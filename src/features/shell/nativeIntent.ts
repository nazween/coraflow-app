/**
 * The logic of `src/app/+native-intent.tsx`: what happens to a link that the operating system hands to the app (a
 * universal link such as https://portal.../a/m/exit_pass/12, a coraflow:// link, the Google sign-in callback).
 *
 * expo-router would otherwise try to open the URL as a screen by itself; `/a/<route>` and `coraflow://signin?code=...`
 * are not screens. This sends every link through `resolveLink` (src/lib/links) instead:
 *
 *  - a person who is signed in and unlocked: the link becomes the route to open (a tab, a module screen, or the Inbox
 *    when the link cannot be routed or the person may not open it);
 *  - anybody else (booting, signed out, locked, in a forced step): the link is kept in the pending slot and opened
 *    after sign-in and unlock. The router stays where it is;
 *  - a link that is not for the router (the sign-in callback): nothing happens, and its single-use code is never kept;
 *  - in web mode and while an update is required: nothing happens and nothing is kept (see `linkGate.ts`);
 *  - a development build only: a /dev/... path (the component gallery) is opened as it is, so that it can still be
 *    reached by typing coraflow://dev/gallery in the dev client. A release build never does this.
 *
 * Returning null tells expo-router not to navigate.
 */
import { getSession } from '@/lib/auth';
import { INBOX_ROUTE, resolveLink, setPendingLink, type LinkInput } from '@/lib/links';
import { createCaps } from '@/lib/modules';
import { getRegistry } from '@/lib/modules/installed';

import { canOpenAppScreens } from './linkGate';

/**
 * The URL path expo-router opens for an app route. Route groups are not part of a URL, so "/(tabs)/inbox" is "/inbox";
 * a module route is unchanged. A query string stays.
 */
export function toUrlPath(route: string): string {
  return route.replace(/^\/\(tabs\)\//, '/');
}

export interface NativeIntentDeps {
  getState?: () => { status: string; me: { capabilities: readonly string[] } | null };
  resolveWebUrl?: (url: string) => string | null;
  /** False in web mode and while an update is required. Defaults to `canOpenAppScreens`. */
  canOpen?: () => boolean;
  /** Whether this is a development build. Defaults to `__DEV__`. */
  isDev?: boolean;
}

/**
 * The app path of a link to the developer gallery ("/dev/gallery", "coraflow://dev/gallery", or a dev-client URL with
 * "/--/dev/gallery"), or null for any other link. Web links (http, https) are never developer links.
 */
export function devGalleryPath(raw: string): string | null {
  const text = raw.trim();
  let path: string;
  if (text.startsWith('/')) {
    path = text;
  } else {
    const match = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(text);
    if (!match || /^https?$/i.test(match[1])) return null;
    const rest = match[2];
    const marker = rest.indexOf('/--/');
    path = marker >= 0 ? rest.slice(marker + 3) : `/${rest}`;
  }
  return path === '/dev' || /^\/dev[/?#]/.test(path) ? path : null;
}

/** Answers what expo-router should open for an incoming link: a path, or null for "stay where you are". */
export function redirectIncomingLink(
  event: { path: string; initial?: boolean },
  deps: NativeIntentDeps = {},
): string | null {
  try {
    if (deps.isDev ?? __DEV__) {
      const dev = devGalleryPath(event.path);
      if (dev !== null) return dev;
    }
    if (!(deps.canOpen ?? canOpenAppScreens)()) return null;
    const input: LinkInput = event.path;
    const state = (deps.getState ?? getSession)();
    if (state.status !== 'signedIn' || state.me === null || state.me === undefined) {
      // Kept for after sign-in and unlock (false for the sign-in callback, which is never kept).
      setPendingLink(input);
      return null;
    }
    const registry = getRegistry();
    const caps = createCaps(state.me.capabilities);
    const result = resolveLink(input, { resolveWebUrl: deps.resolveWebUrl ?? registry.resolveWebUrl, can: caps.can });
    if ('ignored' in result) return null;
    if ('fallback' in result) return toUrlPath(INBOX_ROUTE);
    return toUrlPath(result.route);
  } catch {
    // A link must never crash the app: throwing here would.
    return null;
  }
}
