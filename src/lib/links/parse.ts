import { pathOnly } from './util';

/** The portal's host: the only host whose links the app reads (the universal-link domain of app.config.ts). */
export const PORTAL_HOSTS: readonly string[] = ['portal.coracoraresorts.com'];

/** Universal links are https://<portal host>/a/<app route>. */
const UNIVERSAL_PREFIX = '/a';

/** Longest link text that is read at all. */
const MAX_LINK_LENGTH = 2048;
/** Longest web path handed on to the registry. */
const MAX_WEB_PATH_LENGTH = 300;
/** Longest query (with its "?") kept on a web path; a longer one is dropped. */
const MAX_WEB_QUERY_LENGTH = 300;
/** The first segment of the Google sign-in callback (coraflow://signin?code=...): never a screen to open. */
const SIGNIN_SEGMENT = 'signin';

/**
 * What a piece of link text turned out to be. Nothing here is checked against the app's screens yet:
 *  - `app`      a candidate app route (from a universal link, a coraflow:// link or a bare "/m/..." path)
 *  - `web`      a cleaned web path of the portal with its query, such as "/exitpass/42" or
 *               "/housekeeping/admin/log-status?date=2026-11-23&slot=morning", to be mapped by the module registry
 *               (fragment and trailing slash dropped)
 *  - `ignored`  not for the router: empty, a bare prefix with no route, or the sign-in callback
 *  - `invalid`  something the app does not open (another host, another scheme, a malformed path)
 */
export type ParsedLink =
  | { kind: 'app'; candidate: string }
  | { kind: 'web'; path: string }
  | { kind: 'ignored' }
  | { kind: 'invalid' };

const IGNORED: ParsedLink = { kind: 'ignored' };
const INVALID: ParsedLink = { kind: 'invalid' };

/** Reads text as a link of any of the four forms: universal link, coraflow:// link, portal URL, bare path. */
export function parseLinkString(raw: string): ParsedLink {
  const text = raw.trim();
  if (text === '') return IGNORED;
  if (text.length > MAX_LINK_LENGTH) return INVALID;

  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(text);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name === 'coraflow') return parseSchemeLink(text.slice(scheme[0].length));
    if (name === 'https') return parsePortalUrl(text);
    return INVALID;
  }
  if (text.startsWith('/')) return parsePath(text);
  return INVALID;
}

/** coraflow://m/exit_pass/1, coraflow:///m/exit_pass/1 and coraflow:/m/exit_pass/1 all mean "/m/exit_pass/1". */
function parseSchemeLink(afterScheme: string): ParsedLink {
  const rest = afterScheme.replace(/^\/+/, '');
  const head = pathOnly(rest);
  if (head === '' || firstSegment(head) === SIGNIN_SEGMENT) return IGNORED;
  return { kind: 'app', candidate: `/${rest}` };
}

/** https://portal.../a/<route> is a universal link; any other path on the portal is a web path. */
function parsePortalUrl(text: string): ParsedLink {
  const match = /^https:\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(?:#.*)?$/i.exec(text);
  if (!match || !PORTAL_HOSTS.includes(match[1].toLowerCase())) return INVALID;
  return parsePath(`${match[2] === '' ? '/' : match[2]}${match[3] ?? ''}`);
}

/** A path with an optional query: "/a/<route>" (universal), "/m/..." or "/(tabs)/..." (app), else a web path. */
function parsePath(text: string): ParsedLink {
  const path = pathOnly(text);
  const query = text.slice(path.length).replace(/#.*$/, '');

  if (path === UNIVERSAL_PREFIX || path.startsWith(`${UNIVERSAL_PREFIX}/`)) {
    const rest = path.slice(UNIVERSAL_PREFIX.length);
    if (rest.replace(/\//g, '') === '' || firstSegment(rest.slice(1)) === SIGNIN_SEGMENT) return IGNORED;
    return { kind: 'app', candidate: `${rest}${query}` };
  }
  if (path.startsWith('/m/') || path.startsWith('/(tabs)/')) return { kind: 'app', candidate: `${path}${query}` };

  const clean = cleanWebPath(path);
  return clean === null ? INVALID : { kind: 'web', path: `${clean}${cleanWebQuery(query)}` };
}

/**
 * The query of a web path as the registry sees it ("?date=2026-11-23&slot=morning"), or "" when there is none or it
 * fails a light check (visible ASCII, at most MAX_WEB_QUERY_LENGTH, no backslash). A failing query is dropped and the
 * path is still mapped. The registry hands query values to a manifest's app(params); whatever route comes back is
 * validated again by normalizeAppRoute, so a query cannot open anything new.
 */
function cleanWebQuery(query: string): string {
  if (query.length <= 1 || query.length > MAX_WEB_QUERY_LENGTH) return '';
  return /^\?[\x21-\x7e]+$/.test(query) && !query.includes('\\') ? query : '';
}

/** A web path as the registry sees it: visible ASCII, no empty or dot segments, no trailing slash. */
function cleanWebPath(path: string): string | null {
  if (path.length > MAX_WEB_PATH_LENGTH || !/^\/[\x21-\x7e]*$/.test(path) || path.includes('\\')) return null;
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  const segments = trimmed.slice(1).split('/');
  if (trimmed !== '/' && segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  return trimmed;
}

function firstSegment(text: string): string {
  return text.split('/', 1)[0].toLowerCase();
}

/**
 * Reads the notification id of a push: a whole number or a short text of letters, digits, "_" and "-". Gives
 * undefined for everything else, so that nothing odd travels on to the inbox.
 */
export function readNotificationId(value: unknown): string | undefined {
  try {
    if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
    if (typeof value === 'string') {
      const text = value.trim();
      return /^[A-Za-z0-9_-]{1,64}$/.test(text) ? text : undefined;
    }
  } catch {
    // Reading a hostile value must never stop a push tap.
  }
  return undefined;
}
