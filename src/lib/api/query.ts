/**
 * Query string writer. Arrays are written as `key[]=v` and nested objects as `key[sub]=v` (what Laravel reads),
 * booleans as 1 and 0 (Laravel's `boolean` rule refuses the words true and false), and undefined, null, empty
 * arrays and numbers that are not finite are left out. The brackets stay as they are, as axios does, so that the
 * result is easy to read and every server decodes it the same way.
 */
import type { QueryParams, QueryValue } from './types';

function encode(segments: string[]): string {
  return segments
    .map((segment, index) => {
      const encoded = encodeURIComponent(segment);
      return index === 0 ? encoded : `[${encoded}]`;
    })
    .join('');
}

function push(parts: string[], segments: string[], value: QueryValue): void {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      if (item !== null && typeof item === 'object') push(parts, [...segments, String(index)], item);
      else push(parts, [...segments, ''], item);
    });
    return;
  }
  if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) push(parts, [...segments, key], item);
    return;
  }
  let text: string;
  if (typeof value === 'boolean') text = value ? '1' : '0';
  else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return;
    text = String(value);
  } else text = value;
  // An empty segment is the `[]` of an array item.
  parts.push(`${encode(segments)}=${encodeURIComponent(text)}`);
}

/** The query string without the leading "?", or "" when there is nothing to write. */
export function serializeQuery(query: QueryParams | undefined): string {
  if (!query) return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(query)) push(parts, [key], value);
  return parts.join('&');
}
