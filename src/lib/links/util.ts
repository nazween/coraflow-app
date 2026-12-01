/** Percent-decodes text, or gives null when the text holds a broken escape such as "%E0%A4%A". */
export function safeDecode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** Cuts a path at the first "?" or "#", so that only the path part is left. */
export function pathOnly(text: string): string {
  const at = text.search(/[?#]/);
  return at === -1 ? text : text.slice(0, at);
}

/**
 * Splits "/a/b" into ["a", "b"]. The root "/" gives []; one trailing slash is allowed. Gives null for text that
 * does not start with "/" and for a path with an empty segment ("/a//b").
 */
export function segmentsOf(path: string): string[] | null {
  if (!path.startsWith('/')) return null;
  let body = path.slice(1);
  if (body.endsWith('/')) body = body.slice(0, -1);
  if (body === '') return [];
  const parts = body.split('/');
  return parts.includes('') ? null : parts;
}
