/**
 * The one call of the Freedom Menu module (wave A plan 3.6). The answer is checked with a zod schema and mapped to the shape the
 * screen uses before anything else sees it.
 *
 *   GET /freedom-menu    every active article by category then name; the server caches it for 60 seconds
 *
 * It is read only: nothing in the app writes a price.
 */
import { api, type ApiMeta } from '@/lib/api';

import { freedomMenuAnswerSchema, type FreedomMenuAnswer } from './schemas';
import type { FreedomMenu, MenuCategory, MenuItem } from './types';

/** Where an article with no category is listed. */
export const OTHER_CATEGORY = 'Other';

const DEFAULT_CURRENCY = 'USD';

/**
 * The categories as chips: the server's order, then any category that only the articles mention, in the order they first
 * appear. A category with no article is left out, and each count is the number of articles in it, so a chip and its list agree.
 */
export function categoriesOf(listed: FreedomMenuAnswer['categories'], items: readonly MenuItem[]): MenuCategory[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);

  const result: MenuCategory[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const count = counts.get(name);
    if (count === undefined || seen.has(name)) return;
    seen.add(name);
    result.push({ name, count });
  };
  for (const category of listed) add(category.name.trim() === '' ? OTHER_CATEGORY : category.name.trim());
  for (const name of counts.keys()) add(name);
  return result;
}

/** Turns the checked answer into the shape the screen uses. Exported for the tests. */
export function toFreedomMenu(answer: FreedomMenuAnswer): FreedomMenu {
  const items: MenuItem[] = answer.items.map((item) => ({
    id: item.id,
    category: item.category ?? OTHER_CATEGORY,
    articleNo: item.article_no,
    name: item.name,
    unit: item.unit,
    price: item.price,
  }));
  const currency = (answer.currency ?? '').trim().toUpperCase();
  return {
    currency: currency === '' ? DEFAULT_CURRENCY : currency,
    updatedAt: answer.updated_at && answer.updated_at.trim() !== '' ? answer.updated_at : null,
    total: items.length,
    categories: categoriesOf(answer.categories, items),
    items,
  };
}

/**
 * Reads the price list. A row that cannot be drawn is left out by the schema; an answer that is not the contract, or one whose
 * every row was left out, throws a plain error, which the screen shows as "Couldn't load".
 */
export async function fetchFreedomMenu(signal?: AbortSignal): Promise<{ data: FreedomMenu; meta: ApiMeta }> {
  const result = await api.get<unknown>('/freedom-menu', { signal });
  return { data: toFreedomMenu(freedomMenuAnswerSchema.parse(result.data)), meta: result.meta };
}
