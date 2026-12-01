/**
 * The shapes the Freedom Menu screens use: what `api.ts` makes out of the checked answer of `GET /freedom-menu`.
 * The query cache holds these (and the disk copy that keeps the list readable offline), so they are plain data: no
 * dates, no functions.
 */

/** One article of the staff shop. */
export interface MenuItem {
  /** The server's id as text, for list keys. */
  id: string;
  /** The category name as the server wrote it; "Other" for an article with none. */
  category: string;
  /** The article number, or null when the server has none. */
  articleNo: string | null;
  name: string;
  /** "bottle", "plate", "500 ml": how it is sold, or null. */
  unit: string | null;
  /** The price as the server sends it: a decimal string with two decimals ("12.50"). Shown with `money()`. */
  price: string;
}

/** A category chip: its name and how many articles are in it. */
export interface MenuCategory {
  name: string;
  count: number;
}

export interface FreedomMenu {
  /** The currency code of every price; "USD" when the server says nothing. */
  currency: string;
  /** When the newest change to any article was made (ISO text from the server), or null. */
  updatedAt: string | null;
  /** How many articles there are. */
  total: number;
  /** In the server's order, left out when empty. Counts are worked out from `items`, so a chip never disagrees with its list. */
  categories: MenuCategory[];
  /** Active articles, by category and then name, as the server sent them. */
  items: MenuItem[];
}
