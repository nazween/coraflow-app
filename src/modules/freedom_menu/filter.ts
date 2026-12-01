/**
 * Search and category filtering of the price list. The list is small, so the phone does it: no request, no waiting.
 */
import type { MenuItem } from './types';

/** The "All" chip. A category name is never empty (an article with none is listed under "Other"), so '' cannot clash. */
export const ALL_CATEGORIES = '';

/** Lower case with the accents taken off, so "Cafe" finds "Café" and "WATER" finds "water". */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * The words of a search. Each is lower case; a leading "#" is dropped so that "#1042" finds article 1042, as the row shows it.
 * A search of only spaces or "#" has no words and matches everything.
 */
export function searchWords(query: string): string[] {
  return fold(query)
    .split(/\s+/)
    .map((word) => word.replace(/^#+/, ''))
    .filter((word) => word !== '');
}

/** The text a search looks in: name, unit and article number. */
function searchable(item: MenuItem): string {
  return fold(`${item.name} ${item.unit ?? ''} ${item.articleNo ?? ''}`);
}

/** The articles of one category (`ALL_CATEGORIES` for every one), in the order they came. */
export function inCategory(items: readonly MenuItem[], category: string): MenuItem[] {
  return category === ALL_CATEGORIES ? [...items] : items.filter((item) => item.category === category);
}

/** The articles whose name, unit or article number holds every word of the search. Case and accents are ignored. */
export function matchesSearch(items: readonly MenuItem[], query: string): MenuItem[] {
  const words = searchWords(query);
  if (words.length === 0) return [...items];
  return items.filter((item) => {
    const text = searchable(item);
    return words.every((word) => text.includes(word));
  });
}

/** Search and category together: the category first, then the search inside it. */
export function filterItems(items: readonly MenuItem[], options: { query: string; category: string }): MenuItem[] {
  return matchesSearch(inCategory(items, options.category), options.query);
}
