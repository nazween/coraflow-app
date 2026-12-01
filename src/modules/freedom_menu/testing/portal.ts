/**
 * A stand-in for `GET /freedom-menu` and made-up articles, for the tests of this module only. Nothing here is real: the shop,
 * the names and the numbers are invented.
 */
import { ok, type FakeServer } from '@/testing';

/** The capabilities of an ordinary person: the screen opens, and the launcher tile shows. */
export const CAPS = ['freedom_menu.access', 'freedom_menu.menu'];

export interface AnswerItem {
  id: number;
  category: string | null;
  article_no: string | number | null;
  name: string;
  unit: string | null;
  price: string | number;
}

export interface Answer {
  currency?: string | null;
  updated_at?: string | null;
  total?: number;
  categories?: { name: string; icon?: string | null; count?: number }[] | null;
  items: AnswerItem[];
}

/** Ten articles in three categories, in the order the server sends them: by category, then by name. */
export const ITEMS: AnswerItem[] = [
  { id: 1, category: 'Beverage', article_no: '1055', name: 'Cola 330 ml', unit: 'can', price: '3.00' },
  { id: 2, category: 'Beverage', article_no: '1060', name: 'Iced Coffee', unit: 'cup', price: '4.75' },
  { id: 3, category: 'Beverage', article_no: '1071', name: 'Orange Juice', unit: 'glass', price: '3.50' },
  { id: 4, category: 'Beverage', article_no: '1042', name: 'Water 500 ml', unit: 'bottle', price: '2.50' },
  { id: 5, category: 'Food', article_no: '2001', name: 'Chicken Sandwich', unit: 'plate', price: '12.50' },
  { id: 6, category: 'Food', article_no: '2022', name: 'Fish Curry', unit: 'plate', price: '14.00' },
  { id: 7, category: 'Food', article_no: '2030', name: 'Fries', unit: 'portion', price: '5.05' },
  { id: 8, category: 'Food', article_no: '2010', name: 'Garden Salad', unit: 'bowl', price: '9.00' },
  { id: 9, category: 'Snacks', article_no: '3001', name: 'Candy Bar', unit: 'piece', price: '1.00' },
  { id: 10, category: 'Snacks', article_no: '3010', name: 'Peanuts', unit: 'pack', price: '0.50' },
];

/** Two days ago, as the server writes it, so "updated" is always in the current year's wording. */
export function recently(): string {
  return new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
}

/** The whole answer: ten articles, three categories with their icons, a date. Pass the parts to change. */
export function answer(overrides: Partial<Answer> = {}): Answer {
  return {
    currency: 'USD',
    updated_at: recently(),
    total: ITEMS.length,
    categories: [
      { name: 'Beverage', icon: 'cup', count: 4 },
      { name: 'Food', icon: 'restaurant', count: 4 },
      { name: 'Snacks', icon: 'default', count: 2 },
    ],
    items: ITEMS,
    ...overrides,
  };
}

/** Puts `GET /freedom-menu` on the fake server. */
export function installMenuRoute(server: FakeServer, body: Answer = answer()): void {
  server.get('/freedom-menu', () => ok(body));
}
