import { safeDecode } from './util';

/** The five tabs of the signed-in app (plan section 4.2: src/app/(tabs)/). */
export const TAB_NAMES = ['home', 'feed', 'apps', 'inbox', 'me'] as const;

/**
 * The foundation screens a link may open: the tabs. Every other foundation screen (sign-in, PIN, lock,
 * update-required, web mode, hand-off, probe) is chosen by the session state and never by a link, so a link to
 * one of them is refused.
 */
export const FOUNDATION_ROUTES: readonly string[] = TAB_NAMES.map((tab) => `/(tabs)/${tab}`);

/** Where a link that cannot be routed lands. */
export const INBOX_ROUTE = '/(tabs)/inbox';

/** Where a link to something the app no longer has lands (see RETIRED_MODULES). */
export const HOME_ROUTE = '/(tabs)/home';

/**
 * Modules that were part of the app once and are gone (the Noticeboard, removed by the owner on 2026-11-28). The portal may still
 * hold a link, a notification row or a Recent entry that names one, so a link to a retired module opens Home quietly instead of
 * a "not found" screen. The module itself has no screen, no manifest and no query key left.
 */
export const RETIRED_MODULES: readonly string[] = ['notice'];

/**
 * The website pages of the retired modules. The registry no longer maps them (their manifests are gone), so they would fall
 * back to the Inbox; a page of this list opens Home like an app route of the module does. A page and everything below it.
 */
export const RETIRED_WEB_PATHS: readonly string[] = ['/portal/noticeboard'];

const MAX_ROUTE_LENGTH = 300;
const MAX_QUERY_LENGTH = 200;

/** Visible ASCII only: no spaces, no control characters, no letters outside ASCII. */
const PRINTABLE = /^[\x21-\x7e]+$/;
/** A decoded path segment. Brackets and colons are not allowed, so an unfilled "[id]" or ":id" is refused. */
const SEGMENT = /^[A-Za-z0-9_.~()-]{1,100}$/;
/** Module ids are lower snake case (plan section 6). */
const MODULE_ID = /^[a-z][a-z0-9_]*$/;
/** What a query string may hold before decoding; "/" is not in the list. */
const QUERY_SAFE = /^[A-Za-z0-9_\-.~%=&+,:@!*()']*$/;

/**
 * Checks that text is a route this app may open and gives it back in plain form, or null.
 *
 * Accepted: "/m/<module>[/...]" and "/(tabs)/<tab>", each with an optional query string. A trailing slash and a
 * fragment are dropped; percent-escapes in the path are decoded once. Everything else is refused: other screens,
 * absolute and protocol-relative URLs, backslashes, "." and ".." segments, empty segments, unfilled templates,
 * double encoding, and a query string that carries a URL. A link is outside input the app controls, so this is the
 * one gate between a link and the navigator.
 */
export function normalizeAppRoute(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text.length === 0 || text.length > MAX_ROUTE_LENGTH || !PRINTABLE.test(text)) return null;
  if (!text.startsWith('/')) return null;

  const hash = text.indexOf('#');
  const withoutHash = hash === -1 ? text : text.slice(0, hash);
  const questionMark = withoutHash.indexOf('?');
  let pathPart = questionMark === -1 ? withoutHash : withoutHash.slice(0, questionMark);
  const query = questionMark === -1 ? '' : withoutHash.slice(questionMark + 1);

  if (pathPart.length > 1 && pathPart.endsWith('/')) pathPart = pathPart.slice(0, -1);
  const segments: string[] = [];
  for (const part of pathPart.slice(1).split('/')) {
    const decoded = safeDecode(part);
    if (decoded === null || !SEGMENT.test(decoded) || decoded === '.' || decoded === '..') return null;
    segments.push(decoded);
  }

  if (segments[0] === 'm') {
    if (segments.length < 2 || !MODULE_ID.test(segments[1])) return null;
  } else if (segments[0] === '(tabs)') {
    if (segments.length !== 2 || !(TAB_NAMES as readonly string[]).includes(segments[1])) return null;
  } else {
    return null;
  }

  if (query !== '' && !isSafeQuery(query)) return null;
  return `/${segments.join('/')}${query === '' ? '' : `?${query}`}`;
}

function isSafeQuery(query: string): boolean {
  if (query.length > MAX_QUERY_LENGTH || !QUERY_SAFE.test(query)) return false;
  const decoded = safeDecode(query);
  if (decoded === null) return false;
  // A decoded value may not smuggle a URL or a control character to a screen that reads its parameters.
  return !/[\x00-\x1f\x7f\\]|\/\//.test(decoded);
}

/** The module id of a "/m/<module>/..." route, or null for any other text. */
export function moduleOfRoute(route: string): string | null {
  const match = /^\/m\/([a-z][a-z0-9_]*)(?:[/?#]|$)/.exec(route);
  return match ? match[1] : null;
}

/** True for a "/m/<module>/..." route of a retired module (see RETIRED_MODULES). */
export function isRetiredRoute(route: string): boolean {
  const module = moduleOfRoute(route);
  return module !== null && RETIRED_MODULES.includes(module);
}

/** True for a web path (with or without its query) that is, or lies under, a page of a retired module. */
export function isRetiredWebPath(path: string): boolean {
  const clean = path.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '');
  return RETIRED_WEB_PATHS.some((page) => clean === page || clean.startsWith(`${page}/`));
}

/** The capability that opens a route: "<module>.access" for a module route, null for a tab (no key needed). */
export function accessCapabilityFor(route: string): string | null {
  const module = moduleOfRoute(route);
  return module === null ? null : `${module}.access`;
}
