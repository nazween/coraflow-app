import { ALL_CATEGORIES, filterItems, inCategory, matchesSearch, searchWords } from '../filter';
import { toFreedomMenu } from '../api';
import { freedomMenuAnswerSchema } from '../schemas';
import { answer } from '../testing/portal';

const items = toFreedomMenu(freedomMenuAnswerSchema.parse(answer())).items;
const names = (list: readonly { name: string }[]) => list.map((item) => item.name);

describe('the words of a search', () => {
  it('lower-cases, splits on spaces and drops a leading #', () => {
    expect(searchWords('  Water   500 ')).toEqual(['water', '500']);
    expect(searchWords('#1042')).toEqual(['1042']);
    expect(searchWords('cafe')).toEqual(['cafe']);
    expect(searchWords('Café')).toEqual(['cafe']);
  });

  it('has no words for nothing, spaces or only a #', () => {
    expect(searchWords('')).toEqual([]);
    expect(searchWords('   ')).toEqual([]);
    expect(searchWords('#')).toEqual([]);
  });
});

describe('search', () => {
  it('matches the name without regard to case', () => {
    expect(names(matchesSearch(items, 'water'))).toEqual(['Water 500 ml']);
    expect(names(matchesSearch(items, 'WATER'))).toEqual(['Water 500 ml']);
    expect(names(matchesSearch(items, 'cOlA'))).toEqual(['Cola 330 ml']);
  });

  it('matches the unit', () => {
    expect(names(matchesSearch(items, 'plate'))).toEqual(['Chicken Sandwich', 'Fish Curry']);
    expect(names(matchesSearch(items, 'BOTTLE'))).toEqual(['Water 500 ml']);
  });

  it('matches the article number, with or without the # the row shows', () => {
    expect(names(matchesSearch(items, '1042'))).toEqual(['Water 500 ml']);
    expect(names(matchesSearch(items, '#1042'))).toEqual(['Water 500 ml']);
    expect(names(matchesSearch(items, '30'))).toEqual(['Cola 330 ml', 'Fries', 'Candy Bar', 'Peanuts']);
  });

  it('needs every word, in any order, across name, unit and number', () => {
    expect(names(matchesSearch(items, 'water bottle'))).toEqual(['Water 500 ml']);
    expect(names(matchesSearch(items, 'bottle water'))).toEqual(['Water 500 ml']);
    expect(names(matchesSearch(items, 'water plate'))).toEqual([]);
    expect(names(matchesSearch(items, '500 ml'))).toEqual(['Water 500 ml']);
  });

  it('matches part of a word', () => {
    expect(names(matchesSearch(items, 'sand'))).toEqual(['Chicken Sandwich']);
  });

  it('finds nothing for a word that is nowhere, and everything for an empty search', () => {
    expect(matchesSearch(items, 'pizza')).toEqual([]);
    expect(matchesSearch(items, '')).toHaveLength(10);
    expect(matchesSearch(items, '  #  ')).toHaveLength(10);
  });

  it('keeps the order of the list', () => {
    expect(names(matchesSearch(items, 'a'))).toEqual(names(items.filter((item) => /a/i.test(`${item.name} ${item.unit} ${item.articleNo}`))));
  });

  it('does not change the list it was given', () => {
    const copy = [...items];
    matchesSearch(items, 'water');
    expect(items).toEqual(copy);
  });
});

describe('category', () => {
  it('keeps every article for "All" and one category otherwise', () => {
    expect(inCategory(items, ALL_CATEGORIES)).toHaveLength(10);
    expect(names(inCategory(items, 'Snacks'))).toEqual(['Candy Bar', 'Peanuts']);
    expect(inCategory(items, 'Nothing')).toEqual([]);
  });
});

describe('search and category together', () => {
  it('searches inside the chosen category only', () => {
    // "plate" is Food; "a" would match drinks and snacks too.
    expect(names(filterItems(items, { query: 'plate', category: 'Food' }))).toEqual(['Chicken Sandwich', 'Fish Curry']);
    expect(names(filterItems(items, { query: 'plate', category: 'Beverage' }))).toEqual([]);
    expect(names(filterItems(items, { query: '30', category: 'Snacks' }))).toEqual(['Candy Bar', 'Peanuts']);
    expect(names(filterItems(items, { query: '30', category: ALL_CATEGORIES }))).toHaveLength(4);
  });

  it('is the whole category for an empty search, and the whole search for "All"', () => {
    expect(filterItems(items, { query: '', category: 'Food' })).toHaveLength(4);
    expect(names(filterItems(items, { query: 'cola', category: ALL_CATEGORIES }))).toEqual(['Cola 330 ml']);
  });
});
