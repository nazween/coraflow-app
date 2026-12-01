import { OTHER_CATEGORY, categoriesOf, toFreedomMenu } from '../api';
import { NO_DRAWABLE_ROW, freedomMenuAnswerSchema, menuItemSchema } from '../schemas';
import { ITEMS, answer } from '../testing/portal';

describe('the answer of GET /freedom-menu', () => {
  it('accepts the contract of the plan', () => {
    const parsed = freedomMenuAnswerSchema.parse(answer({ updated_at: '2026-11-12T09:30:00+05:00' }));

    expect(parsed.currency).toBe('USD');
    expect(parsed.updated_at).toBe('2026-11-12T09:30:00+05:00');
    expect(parsed.items).toHaveLength(10);
    expect(parsed.items[3]).toEqual({ id: '4', category: 'Beverage', article_no: '1042', name: 'Water 500 ml', unit: 'bottle', price: '2.50' });
    expect(parsed.categories.map((category) => category.name)).toEqual(['Beverage', 'Food', 'Snacks']);
  });

  it('ignores a key it does not know (a newer server)', () => {
    const parsed = freedomMenuAnswerSchema.parse({ ...answer(), shop_open: true, items: [{ ...ITEMS[0], image: 'x.png' }] });
    expect(parsed.items).toHaveLength(1);
  });

  it('allows a missing category, unit, article number, date, currency and category list', () => {
    const parsed = freedomMenuAnswerSchema.parse({ items: [{ id: 7, name: 'Test Item', price: '1.00' }] });

    expect(parsed.items[0]).toEqual({ id: '7', category: null, article_no: null, name: 'Test Item', unit: null, price: '1.00' });
    expect(parsed.categories).toEqual([]);
    expect(parsed.currency).toBeUndefined();
  });

  it('turns blank text into null and a numeric article number into text', () => {
    const item = menuItemSchema.parse({ id: 1, category: '  ', article_no: 1042, name: ' Test Item ', unit: '', price: 2.5 });
    expect(item).toEqual({ id: '1', category: null, article_no: '1042', name: 'Test Item', unit: null, price: '2.5' });
  });

  it('refuses a row without what it cannot be drawn without: a name and a price that is a number', () => {
    expect(menuItemSchema.safeParse({ id: 1, price: '1.00' }).success).toBe(false);
    expect(menuItemSchema.safeParse({ id: 1, name: '   ', price: '1.00' }).success).toBe(false);
    expect(menuItemSchema.safeParse({ id: 1, name: 'Test Item' }).success).toBe(false);
    expect(menuItemSchema.safeParse({ id: 1, name: 'Test Item', price: 'free' }).success).toBe(false);
    expect(menuItemSchema.safeParse({ id: 1, name: 'Test Item', price: '' }).success).toBe(false);
  });

  it('leaves out a row that cannot be drawn and keeps the others', () => {
    const parsed = freedomMenuAnswerSchema.parse({
      items: [
        ITEMS[0],
        { id: 21, name: '   ', price: '1.00' },
        { id: 22, name: 'Test Item', price: 'free' },
        { id: 23, price: '1.00' },
        'not a row',
        null,
        ITEMS[3],
      ],
    });

    expect(parsed.items.map((item) => item.id)).toEqual(['1', '4']);
  });

  it('works out the total and the chip counts from the rows it kept', () => {
    const menu = toFreedomMenu(
      freedomMenuAnswerSchema.parse(answer({ total: 11, items: [...ITEMS, { id: 30, category: 'Snacks', article_no: null, name: ' ', unit: null, price: '1.00' }] })),
    );

    expect(menu.total).toBe(10);
    expect(menu.categories.find((category) => category.name === 'Snacks')?.count).toBe(2);
  });

  it('fails the load when the answer is not the contract, or when every row it sent was left out', () => {
    expect(() => freedomMenuAnswerSchema.parse({ items: 'none' })).toThrow();
    expect(() => freedomMenuAnswerSchema.parse({})).toThrow();
    expect(() => freedomMenuAnswerSchema.parse(null)).toThrow();
    expect(() => freedomMenuAnswerSchema.parse({ items: [{ id: 1, price: '1.00' }] })).toThrow(NO_DRAWABLE_ROW);
    expect(() => freedomMenuAnswerSchema.parse({ items: [{ id: 1, name: '   ', price: '1.00' }, { id: 2, name: 'Test Item', price: 'free' }] })).toThrow(
      NO_DRAWABLE_ROW,
    );
    // An empty list is a real answer: "No prices yet".
    expect(freedomMenuAnswerSchema.parse({ items: [] }).items).toEqual([]);
  });
});

describe('the shape the screen uses', () => {
  it('keeps the order of the server and counts the articles of each category itself', () => {
    const menu = toFreedomMenu(freedomMenuAnswerSchema.parse(answer({ updated_at: '2026-11-12T09:30:00+05:00' })));

    expect(menu.currency).toBe('USD');
    expect(menu.updatedAt).toBe('2026-11-12T09:30:00+05:00');
    expect(menu.total).toBe(10);
    expect(menu.categories).toEqual([
      { name: 'Beverage', count: 4 },
      { name: 'Food', count: 4 },
      { name: 'Snacks', count: 2 },
    ]);
    expect(menu.items.map((item) => item.name).slice(0, 2)).toEqual(['Cola 330 ml', 'Iced Coffee']);
    expect(menu.items[3]).toEqual({ id: '4', category: 'Beverage', articleNo: '1042', name: 'Water 500 ml', unit: 'bottle', price: '2.50' });
  });

  it("trusts the articles over the server's own counts, so a chip and its list agree", () => {
    const menu = toFreedomMenu(
      freedomMenuAnswerSchema.parse(
        answer({
          total: 99,
          categories: [
            { name: 'Beverage', count: 50 },
            { name: 'Food', count: 0 },
          ],
        }),
      ),
    );

    expect(menu.total).toBe(10);
    expect(menu.categories.find((category) => category.name === 'Beverage')?.count).toBe(4);
    expect(menu.categories.find((category) => category.name === 'Food')?.count).toBe(4);
  });

  it('lists an article with no category under "Other", and a category that only the articles name after the listed ones', () => {
    const menu = toFreedomMenu(
      freedomMenuAnswerSchema.parse({
        categories: [{ name: 'Food' }],
        items: [
          { id: 1, category: null, name: 'Test Item', price: '1.00' },
          { id: 2, category: 'Merchandise', name: 'Test Hat', price: '10.00' },
          { id: 3, category: 'Food', name: 'Test Plate', price: '5.00' },
        ],
      }),
    );

    expect(menu.items[0].category).toBe(OTHER_CATEGORY);
    expect(menu.categories).toEqual([
      { name: 'Food', count: 1 },
      { name: OTHER_CATEGORY, count: 1 },
      { name: 'Merchandise', count: 1 },
    ]);
  });

  it('leaves out a category with no article, and does not list one twice', () => {
    const items = toFreedomMenu(freedomMenuAnswerSchema.parse(answer({ items: [ITEMS[0]] }))).items;
    const categories = categoriesOf([{ name: 'Beverage' }, { name: 'Empty' }, { name: 'Beverage' }], items);

    expect(categories).toEqual([{ name: 'Beverage', count: 1 }]);
  });

  it('takes the currency in upper case and falls back to USD; a blank date is no date', () => {
    expect(toFreedomMenu(freedomMenuAnswerSchema.parse({ currency: ' usd ', updated_at: '  ', items: [] }))).toMatchObject({
      currency: 'USD',
      updatedAt: null,
    });
    expect(toFreedomMenu(freedomMenuAnswerSchema.parse({ currency: null, items: [] })).currency).toBe('USD');
    expect(toFreedomMenu(freedomMenuAnswerSchema.parse({ currency: 'mvr', items: [] })).currency).toBe('MVR');
  });
});
