export type ProbeLanding = 'home' | 'login';

/** Splits "https://host/path?x#y" into host and path without relying on the URL class. */
function hostAndPath(url: string): { host: string; path: string } | null {
  const match = /^https?:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(url.trim());
  if (!match) return null;
  return { host: match[1].toLowerCase(), path: match[2] ?? '/' };
}

function isUnder(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

/**
 * Says where a settled navigation landed: the portal's /home (the saved session survived) or /login (it did not).
 * Any other address, another host, or an unreadable URL answers null: the probe keeps waiting for the next one.
 */
export function classifyLanding(url: string | undefined | null, webBase: string): ProbeLanding | null {
  if (!url) return null;
  const landed = hostAndPath(url);
  const expected = hostAndPath(webBase);
  if (!landed || !expected || landed.host !== expected.host) return null;
  if (isUnder(landed.path, '/home')) return 'home';
  if (isUnder(landed.path, '/login')) return 'login';
  return null;
}
