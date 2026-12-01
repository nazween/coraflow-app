import { env } from '@/env';

const ORIGIN = /^(https?):\/\/([^/?#]+)/i;

function originOf(url: string): string | null {
  const match = ORIGIN.exec(url);
  return match ? `${match[1].toLowerCase()}://${match[2].toLowerCase()}` : null;
}

/**
 * True for a URL on the portal's own origin (the API or the website). The bearer is sent only there: a flag address that
 * points anywhere else is loaded as it is, with no header, so the token never leaves for another host.
 */
export function isPortalUrl(url: string): boolean {
  const origin = originOf(url);
  return origin !== null && [env.apiBase, env.webBase].some((base) => originOf(base) === origin);
}
