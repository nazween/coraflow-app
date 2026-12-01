import { parseLinkString, readNotificationId } from './parse';
import { HOME_ROUTE, accessCapabilityFor, isRetiredRoute, isRetiredWebPath, normalizeAppRoute } from './routes';
import type { LinkDeps, LinkInput, LinkResult, PushLinkData } from './types';

function fallback(notificationId?: string): LinkResult {
  return notificationId === undefined ? { fallback: 'inbox' } : { fallback: 'inbox', notificationId };
}

/**
 * Turns an incoming link into what the app should do. Pure: it navigates nowhere; the shell calls it from the
 * notification-tap listener and the Linking listener and then acts on the answer. It never throws.
 *
 * Input forms:
 *  - push data `{route?, url?, type?, notification_id?}`: `route` wins; otherwise `url` (a web path, or any of the
 *    forms below) is mapped through `deps.resolveWebUrl`. When neither gives an allowed route the answer is the
 *    inbox together with the notification id.
 *  - a universal link `https://portal.coracoraresorts.com/a/<route>`
 *  - a `coraflow://<route>` link (the sign-in callback `coraflow://signin?code=...` is `{ignored:true}`: it belongs
 *    to the Google sign-in flow and carries a single-use code)
 *  - a bare web path such as "/tasks" (a bare "/m/..." or "/(tabs)/..." path is read as an app route)
 *
 * Every route is validated (see normalizeAppRoute) before it is returned, whatever its source, and a "/m/<module>"
 * route is returned only when `deps.can("<module>.access")` holds. Anything else falls back to the inbox. The one exception is a
 * link to a retired module (RETIRED_MODULES in routes.ts, such as the removed Noticeboard): it opens Home, whatever the person's
 * capabilities, so an old link never lands on an error screen.
 */
export function resolveLink(input: LinkInput, deps: LinkDeps): LinkResult {
  if (typeof input === 'string') {
    try {
      return resolveText(input, deps);
    } catch {
      return fallback();
    }
  }
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) return resolvePush(input, deps);
  return { ignored: true };
}

function resolvePush(data: PushLinkData, deps: LinkDeps): LinkResult {
  let notificationId: string | undefined;
  try {
    notificationId = readNotificationId(data.notification_id);
    const route = data.route;
    if (typeof route === 'string') {
      const accepted = acceptRoute(route, deps);
      if (accepted !== null) return { route: accepted };
    }
    const url = data.url;
    if (typeof url === 'string') {
      const result = resolveText(url, deps);
      if ('route' in result) return result;
    }
  } catch {
    // A push tap must always end somewhere: the inbox.
  }
  return fallback(notificationId);
}

function resolveText(text: string, deps: LinkDeps): LinkResult {
  const parsed = parseLinkString(text);
  switch (parsed.kind) {
    case 'ignored':
      return { ignored: true };
    case 'app': {
      const route = acceptRoute(parsed.candidate, deps);
      return route === null ? fallback() : { route };
    }
    case 'web': {
      if (isRetiredWebPath(parsed.path)) return { route: HOME_ROUTE };
      const route = acceptRoute(mapWebPath(parsed.path, deps), deps);
      return route === null ? fallback() : { route };
    }
    default:
      return fallback();
  }
}

/** Asks the registry for the app route of a web path. Whatever it answers is checked again by acceptRoute. */
function mapWebPath(path: string, deps: LinkDeps): unknown {
  try {
    return deps.resolveWebUrl(path);
  } catch {
    return null;
  }
}

/** The route in plain form when it is a screen the app opens and the person may open it, else null. */
function acceptRoute(candidate: unknown, deps: LinkDeps): string | null {
  const route = normalizeAppRoute(candidate);
  if (route === null) return null;
  if (isRetiredRoute(route)) return HOME_ROUTE;
  const capability = accessCapabilityFor(route);
  if (capability === null || deps.can === undefined) return route;
  try {
    return deps.can(capability) === true ? route : null;
  } catch {
    return null;
  }
}
