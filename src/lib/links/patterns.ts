import { pathOnly, safeDecode, segmentsOf } from './util';

/** The values a pattern captured, by parameter name. */
export type PatternParams = Record<string, string>;

/** A parameter is a whole path segment written ":name". */
const PARAM = /^:([A-Za-z_][A-Za-z0-9_]*)$/;

/**
 * Matches a path against a pattern whose ":name" segments each capture one segment.
 *
 *   matchPattern('/exitpass/:id', '/exitpass/42')  ->  { id: '42' }
 *   matchPattern('/tasks', '/tasks')               ->  {}
 *   matchPattern('/tasks', '/exitpass')            ->  null
 *
 * A query string or fragment on either side is ignored, and so is one trailing slash. Captured values are
 * percent-decoded. The segment count must be equal and a captured segment cannot be empty. Gives null for no
 * match and for anything that is not text; it never throws.
 */
export function matchPattern(pattern: string, path: string): PatternParams | null {
  if (typeof pattern !== 'string' || typeof path !== 'string') return null;
  const patternSegments = segmentsOf(pathOnly(pattern));
  const pathSegments = segmentsOf(pathOnly(path));
  if (!patternSegments || !pathSegments || patternSegments.length !== pathSegments.length) return null;

  const params: PatternParams = {};
  for (let i = 0; i < patternSegments.length; i += 1) {
    const expected = patternSegments[i];
    const actual = pathSegments[i];
    const param = PARAM.exec(expected);
    if (!param) {
      if (expected !== actual) return null;
      continue;
    }
    const name = param[1];
    if (name === '__proto__') return null;
    const value = safeDecode(actual);
    if (value === null || value === '') return null;
    params[name] = value;
  }
  return params;
}

/**
 * Fills the ":name" segments of a pattern with values, so that a web path's captures can be turned into an app
 * route:  fill('/m/exit_pass/:id', { id: '42' })  ->  '/m/exit_pass/42'.
 *
 * Each value is percent-encoded, so that a value can never add a segment, a query or a fragment. A literal query
 * string on the pattern is kept as it is and is not substituted. Throws when a value is missing or empty: that is
 * a mistake in the pattern or its caller, not something a link can cause.
 */
export function fill(pattern: string, params: Readonly<Record<string, string | number>>): string {
  const split = pattern.search(/[?#]/);
  const pathPart = split === -1 ? pattern : pattern.slice(0, split);
  const suffix = split === -1 ? '' : pattern.slice(split);

  const filled = pathPart
    .split('/')
    .map((segment) => {
      const param = PARAM.exec(segment);
      if (!param) return segment;
      const name = param[1];
      const value = Object.prototype.hasOwnProperty.call(params, name) ? params[name] : undefined;
      if (value === undefined || value === null || String(value) === '') {
        throw new Error(`fill: no value for ":${name}" in "${pattern}"`);
      }
      return encodeURIComponent(String(value));
    })
    .join('/');

  return filled + suffix;
}
