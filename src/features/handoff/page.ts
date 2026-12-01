/**
 * Small pure helpers around the portal's hand-off page (GET /auth/app/migrate), kept apart from React so that
 * the orchestration and the web view share one definition of "the portal" and "an answer".
 */

export const MIGRATE_PATH = '/auth/app/migrate';

/** The portal's one-time codes are 64 hex characters today; accept any plain token of a sensible size. */
const CODE_SHAPE = /^[A-Za-z0-9_-]{16,200}$/;

/** The real answer is a few dozen characters. Anything bigger is some other page: do not even parse it. */
const MAX_BODY_LENGTH = 4096;

/** https://portal.example/auth/app/migrate?challenge=<challenge> */
export function migrateUrl(webBase: string, challenge: string): string {
  return `${webBase.replace(/\/+$/, '')}${MIGRATE_PATH}?challenge=${encodeURIComponent(challenge)}`;
}

/**
 * The code in the text of the page, or null. A page that is not the JSON answer (the login page after a
 * redirect, a challenge page, an error page) and {"code": null} both read as null.
 */
export function parseMigrateBody(text: string | null | undefined): string | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_BODY_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const code = (value as Record<string, unknown>).code;
  return typeof code === 'string' && CODE_SHAPE.test(code) ? code : null;
}

/**
 * "https://host[:port]" of an http(s) URL, lower-cased; null for anything else. Written without the URL class,
 * whose `origin` React Native does not implement everywhere. The whole authority is kept, so a URL with a
 * user name in front of another host ("https://portal.example@evil.test") never matches the portal.
 */
export function originOf(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const match = /^(https?):\/\/([^/?#]+)/i.exec(url.trim());
  return match ? `${match[1].toLowerCase()}://${match[2].toLowerCase()}` : null;
}

/** True when `url` is on the same origin as `base`. */
export function isSameOrigin(url: string | null | undefined, base: string): boolean {
  const origin = originOf(url);
  return origin !== null && origin === originOf(base);
}

/**
 * True when the text is the portal's own answer: a JSON object that has a "code" key (a string or null). The
 * login page, a challenge page or an error page is not.
 */
export function isMigrateAnswer(text: string | null | undefined): boolean {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_BODY_LENGTH) return false;
  let value: unknown;
  try {
    value = JSON.parse(text.trim());
  } catch {
    return false;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const code = (value as Record<string, unknown>).code;
  return code === null || typeof code === 'string';
}

/**
 * True when `url` is the migrate page itself on the portal (any query or fragment), for example the URL a
 * challenge or error page is served at. False for any other page of the portal, such as the login page after a
 * redirect, and for every other origin.
 */
export function isMigratePage(url: string | null | undefined, base: string): boolean {
  if (!isSameOrigin(url, base) || typeof url !== 'string') return false;
  const path = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(url.trim())?.[1] ?? '';
  return path.replace(/\/+$/, '') === MIGRATE_PATH;
}
