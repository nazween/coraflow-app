import { countLine, itemLabel, itemSubtitle, priceText, spokenPrice, updatedLine } from '../format';
import type { MenuItem } from '../types';

const water: MenuItem = { id: '4', category: 'Beverage', articleNo: '1042', name: 'Water 500 ml', unit: 'bottle', price: '2.50' };

describe('the line under the title', () => {
  it('names the currency and the day of the last change', () => {
    expect(updatedLine({ currency: 'USD', updatedAt: '2026-11-12T09:30:00+05:00' }, '2026-11-23T10:00:00+05:00')).toBe(
      'Freedom Shop prices (USD) · updated 12 Nov',
    );
  });

  it('adds the year when the change was not made this year', () => {
    expect(updatedLine({ currency: 'USD', updatedAt: '2026-11-12T09:30:00+05:00' }, '2027-01-05T10:00:00+05:00')).toBe(
      'Freedom Shop prices (USD) · updated 12 Nov 2026',
    );
  });

  it('reads the date in Maldives time, so a late evening UTC change is already tomorrow', () => {
    expect(updatedLine({ currency: 'USD', updatedAt: '2026-11-11T20:30:00Z' }, '2026-11-23T10:00:00+05:00')).toContain('updated 12 Nov');
  });

  it('is the short line when there is no date, or nothing loaded yet', () => {
    expect(updatedLine({ currency: 'USD', updatedAt: null })).toBe('Freedom Shop prices (USD)');
    expect(updatedLine(undefined)).toBe('Freedom Shop prices (USD)');
    expect(updatedLine({ currency: 'USD', updatedAt: 'not a date' })).toBe('Freedom Shop prices (USD)');
  });

  it('follows the currency the server names', () => {
    expect(updatedLine({ currency: 'MVR', updatedAt: null })).toBe('Freedom Shop prices (MVR)');
  });
});

describe('a row', () => {
  it('has the unit and the article number under the name', () => {
    expect(itemSubtitle(water)).toBe('bottle · #1042');
    expect(itemSubtitle({ unit: 'bottle', articleNo: null })).toBe('bottle');
    expect(itemSubtitle({ unit: null, articleNo: '1042' })).toBe('#1042');
    expect(itemSubtitle({ unit: null, articleNo: null })).toBeUndefined();
  });

  it('writes the price with money(): a dollar sign, two decimals, thousands', () => {
    expect(priceText({ price: '12.50' }, 'USD')).toBe('$12.50');
    expect(priceText({ price: '2' }, 'USD')).toBe('$2.00');
    expect(priceText({ price: '1234.5' }, 'USD')).toBe('$1,234.50');
    expect(priceText({ price: '12.50' }, 'MVR')).toBe('MVR 12.50');
    expect(priceText({ price: 'free' }, 'USD')).toBe('');
  });
});

describe('what a screen reader says', () => {
  it('reads a row as one sentence: name, unit, article, price', () => {
    expect(itemLabel(water, 'USD')).toBe('Water 500 ml, bottle, article 1042, 2 dollars 50');
  });

  it('leaves out the parts an article does not have', () => {
    expect(itemLabel({ ...water, unit: null }, 'USD')).toBe('Water 500 ml, article 1042, 2 dollars 50');
    expect(itemLabel({ ...water, articleNo: null }, 'USD')).toBe('Water 500 ml, bottle, 2 dollars 50');
    expect(itemLabel({ ...water, unit: null, articleNo: null }, 'USD')).toBe('Water 500 ml, 2 dollars 50');
  });

  it.each([
    ['2.50', '2 dollars 50'],
    ['12.50', '12 dollars 50'],
    ['12.00', '12 dollars'],
    ['12', '12 dollars'],
    ['1.00', '1 dollar'],
    ['1.50', '1 dollar 50'],
    ['0.50', '50 cents'],
    ['0.01', '1 cent'],
    ['0', '0 dollars'],
    ['5.05', '5 dollars 5 cents'],
    ['5.01', '5 dollars 1 cent'],
    ['5.1', '5 dollars 10'],
    ['1234.56', '1234 dollars 56'],
  ])('says %s as "%s"', (price, spoken) => {
    expect(spokenPrice(price, 'USD')).toBe(spoken);
  });

  it('reads another currency as it is written, and a price that is not an amount as nothing', () => {
    expect(spokenPrice('12.50', 'MVR')).toBe('MVR 12.50');
    expect(spokenPrice('abc', 'USD')).toBe('');
  });
});

describe('the count under the search', () => {
  it('says how many of the list a search kept', () => {
    expect(countLine(3, 12)).toBe('3 of 12 items');
    expect(countLine(1, 1)).toBe('1 of 1 item');
  });
});
