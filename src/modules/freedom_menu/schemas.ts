/**
 * What the portal sends for the Freedom Shop price list, checked with zod before a screen sees it (wave A plan 3.6):
 *
 *   GET /freedom-menu => {currency: "USD", updated_at, total,
 *                         categories: [{name, icon: cup|restaurant|default, count}],
 *                         items: [{id, category, article_no, name, unit, price: "12.50"}]}
 *
 * A row needs a name and a price that is a number; a row without them is left out and the others are still listed. The rest
 * is loose: an extra key from a newer server is ignored, and a missing category, unit, article number or date is allowed.
 * An answer that is not the contract at all (no `items` list, or no object) fails the load.
 */
import { z } from 'zod';

/** Text that may be missing, null or blank: blank becomes null. */
const optionalText = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text === '' ? null : text;
  });

/** A price as the server sends it ("12.50"), or a number. Kept as text; anything that is not a number is refused. */
const price = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .refine((text) => text !== '' && Number.isFinite(Number(text)), { message: 'A price must be a number' });

export const menuItemSchema = z.object({
  id: z.union([z.number(), z.string()]).transform((value) => String(value)),
  category: optionalText,
  article_no: optionalText,
  name: z.string().trim().min(1),
  unit: optionalText,
  price,
});
export type MenuItemAnswer = z.infer<typeof menuItemSchema>;

export const menuCategorySchema = z.object({
  name: z.string(),
  // `cup`, `restaurant` or `default`: kept for a later icon pass, not drawn today.
  icon: z.string().nullish(),
  count: z.coerce.number().optional(),
});

/** What the load fails with when the server sent articles and not one of them can be drawn. */
export const NO_DRAWABLE_ROW = 'No article of the price list could be read';

/**
 * The articles. `items` must be a list (anything else is not the contract and fails the load), but one row that cannot be drawn
 * (a blank name, a price that is not a number) is left out instead of taking the whole list down: the price list is loaded from
 * an Excel sheet outside the portal, and the website's page shows the other rows too. When the server sent rows and none of
 * them can be drawn, the load still fails, so the screen says "Couldn't load" rather than "No prices yet".
 */
const menuItems = z.array(z.unknown()).transform((rows, context) => {
  const kept: MenuItemAnswer[] = [];
  for (const row of rows) {
    const parsed = menuItemSchema.safeParse(row);
    if (parsed.success) kept.push(parsed.data);
  }
  if (rows.length > 0 && kept.length === 0) {
    context.addIssue({ code: 'custom', message: NO_DRAWABLE_ROW });
    return z.NEVER;
  }
  return kept;
});

/** GET /freedom-menu. */
export const freedomMenuAnswerSchema = z.object({
  currency: z.string().nullish(),
  updated_at: z.string().nullish(),
  total: z.coerce.number().optional(),
  categories: z
    .array(menuCategorySchema)
    .nullish()
    .transform((value) => value ?? []),
  items: menuItems,
});
export type FreedomMenuAnswer = z.infer<typeof freedomMenuAnswerSchema>;
