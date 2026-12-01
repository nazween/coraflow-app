/**
 * Pictures that live on the portal (audit photos, uploads, avatars) and how the app loads them.
 *
 * Since 2026-11-26 every file on the portal needs a sign-in: a request with no browser session and no bearer token is
 * redirected to the login page, so a bare `{uri}` shows nothing. The portal accepts the app's v1 bearer on file URLs, so a
 * picture on the portal host is loaded with `{uri, headers}` (the bearer plus the identity headers of `authHeaders`).
 *
 * The one rule that matters: the bearer goes to the portal host and to no other host. A picture on another host (an
 * Instagram CDN, ibb.co, a Google avatar) is loaded as `{uri}` with no header, and so is a local file.
 *
 *   portalImageSource(path)           async: `{uri, headers?}` or null. For code that is not a component (a `fetch`).
 *   portalImageTarget(path)           sync: `{uri, portal}`, where `uri` is absolute. No token involved.
 *   portalImageSourceWith(path, h)    sync: the same as `portalImageSource`, with headers already in hand (a screen that
 *                                     read `authHeaders()` once for many pictures).
 *
 * The React side (hooks and the `PortalImage` component) is in usePortalImage.ts and PortalImage.tsx.
 */
import { env } from '@/env';

import { authHeaders } from './authHeaders';

/** What expo-image takes as `source`. `headers` is there for a picture on the portal and for no other. */
export interface PortalImageSource {
  uri: string;
  headers?: Record<string, string>;
}

/** Where a picture is: its absolute address, and whether that address is on the portal host. */
export interface PortalImageTarget {
  uri: string;
  portal: boolean;
}

/** `scheme:` at the start: file://, content://, data:, ph://, asset-library://, and the like. */
const HAS_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const WEB_URL = /^(https?):\/\/([^/?#]*)/i;
const DEFAULT_PORTS: Record<string, string> = { http: '80', https: '443' };

/**
 * `scheme://host[:port]` in lower case with the default port left out, or null when the authority is not a plain host (it
 * carries a user name, a backslash, a space or a control character: URL parsers disagree about those, so none of them is
 * ever taken for the portal).
 */
function originOf(scheme: string, authority: string): string | null {
  if (authority === '' || /[@\\\s\u0000-\u001f]/.test(authority)) return null;
  const lower = scheme.toLowerCase();
  const host = authority.toLowerCase();
  const suffix = `:${DEFAULT_PORTS[lower] ?? ''}`;
  return `${lower}://${host.endsWith(suffix) ? host.slice(0, -suffix.length) : host}`;
}

function originOfUrl(url: string): string | null {
  const match = WEB_URL.exec(url);
  return match ? originOf(match[1], match[2]) : null;
}

/** The origins that get the bearer: the website and the API of this build (they are one host in production). */
function portalOrigins(): string[] {
  const origins: string[] = [];
  for (const base of [env.webBase, env.apiBase]) {
    const origin = originOfUrl(base);
    if (origin !== null) origins.push(origin);
  }
  return origins;
}

/**
 * Where a picture is, as an absolute address, and whether it is on the portal.
 *
 *  - a relative path (`audit/photos/inspections/x.jpg`, `/uploads/x.jpg`, `/storage/x.jpg`) is on the portal: it gets the
 *    website's base in front;
 *  - an absolute http(s) address is on the portal when its scheme and host are the portal's (never when it only starts with
 *    the portal's name, or hides another host behind a user name);
 *  - any other address (another host, `file://`, `content://`, `data:`) is returned as it is and is not the portal's;
 *  - null, undefined, empty or blank is null.
 */
export function portalImageTarget(value: string | null | undefined): PortalImageTarget | null {
  if (typeof value !== 'string') return null;
  let text = value.trim();
  if (text === '') return null;
  // `//host/path` is an address without a scheme; the portal serves https only.
  if (text.startsWith('//')) text = `https:${text}`;

  const web = WEB_URL.exec(text);
  if (web) {
    const origin = originOf(web[1], web[2]);
    return { uri: text, portal: origin !== null && portalOrigins().includes(origin) };
  }
  if (HAS_SCHEME.test(text)) return { uri: text, portal: false };

  const base = env.webBase.replace(/\/+$/, '');
  return { uri: `${base}/${text.replace(/^\/+/, '').replace(/ /g, '%20')}`, portal: true };
}

/**
 * The source for expo-image, from headers that are already in hand (`authHeaders()`, read once for a whole list), or null
 * when there is nothing to show yet: no picture at all, or a portal picture while its headers are still being read. A picture
 * on another host never gets them.
 */
export function portalImageSourceWith(value: string | null | undefined, headers: Record<string, string> | null): PortalImageSource | null {
  const target = portalImageTarget(value);
  if (target === null) return null;
  if (!target.portal) return { uri: target.uri };
  if (headers === null) return null;
  return { uri: target.uri, headers };
}

/**
 * The source for expo-image, with the person's current bearer when the picture is on the portal. The token is read through
 * `authHeaders()` at the moment of the call, so a refreshed token is the one used. Null for no picture. Never throws.
 */
export async function portalImageSource(value: string | null | undefined): Promise<PortalImageSource | null> {
  const target = portalImageTarget(value);
  if (target === null) return null;
  if (!target.portal) return { uri: target.uri };
  return { uri: target.uri, headers: await authHeaders() };
}
