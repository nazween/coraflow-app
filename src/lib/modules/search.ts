import type { ModuleManifest } from './types';

function normalize(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, ' ');
}

/** True when `field` starts with `query`, or a word of it does ("exit pass" has the words "exit" and "pass"). */
function startsAWord(field: string, query: string): boolean {
  return field.startsWith(query) || field.includes(` ${query}`);
}

/**
 * How well a module matches, lower is better, or null when it does not match:
 *  0  the title starts with the query
 *  1  a word of the title starts with it
 *  2  a keyword (or a word of one) starts with it
 *  3  the query sits inside the title or a keyword
 *  4  a query of several words, each of which sits inside the title or a keyword
 */
function rank(query: string, tokens: readonly string[], manifest: ModuleManifest): number | null {
  const title = normalize(manifest.title);
  const keywords = (manifest.keywords ?? []).map(normalize);
  const fields = [title, ...keywords];

  if (title.startsWith(query)) return 0;
  if (startsAWord(title, query)) return 1;
  if (keywords.some((keyword) => startsAWord(keyword, query))) return 2;
  if (fields.some((field) => field.includes(query))) return 3;
  if (tokens.length > 1 && tokens.every((token) => fields.some((field) => field.includes(token)))) return 4;
  return null;
}

/**
 * The launcher search: the modules whose title or keywords contain the query, without regard to case. Matches that
 * start at the beginning of the title or of a word come before matches in the middle of a word, and modules of the
 * same rank keep the order they were given in (pass the already sorted `visibleModules`). An empty query returns
 * every module. The input is never changed.
 */
export function searchModules(query: string, modules: readonly ModuleManifest[]): ModuleManifest[] {
  const normalized = normalize(typeof query === 'string' ? query : '');
  if (normalized === '') return [...modules];
  const tokens = normalized.split(' ');

  return modules
    .map((manifest, position) => ({ manifest, position, rank: rank(normalized, tokens, manifest) }))
    .filter((hit): hit is { manifest: ModuleManifest; position: number; rank: number } => hit.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.position - b.position)
    .map((hit) => hit.manifest);
}
