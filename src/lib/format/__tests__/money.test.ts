import { money } from '../money';

type Row = readonly [label: string, amount: unknown, currency: unknown, expected: string];

describe('money', () => {
  const rows: Row[] = [
    ['the plan example', 412.5, 'USD', '$412.50'],
    ['two decimals on a whole number', 412, 'USD', '$412.00'],
    ['zero', 0, 'USD', '$0.00'],
    ['cents only', 0.07, 'USD', '$0.07'],
    ['thousands separators', 1234.5, 'USD', '$1,234.50'],
    ['millions', 1234567.891, 'USD', '$1,234,567.89'],
    ['exactly 1,000', 1000, 'USD', '$1,000.00'],
    ['999.999 rounds up to the next thousand', 999.999, 'USD', '$1,000.00'],
    ['half a cent rounds away from zero', 1.005, 'USD', '$1.01'],
    ['a float that is a hair under', 0.285, 'USD', '$0.29'],
    ['a float sum', 0.1 + 0.2, 'USD', '$0.30'],
    ['a negative amount', -412.5, 'USD', '-$412.50'],
    ['a negative amount that rounds to zero has no sign', -0.001, 'USD', '$0.00'],
    ['negative zero', -0, 'USD', '$0.00'],
    ['a decimal string from the server', '412.50', 'USD', '$412.50'],
    ['a decimal string with one decimal', '412.5', 'USD', '$412.50'],
    ['a whole-number string', '1200', 'USD', '$1,200.00'],
    ['a string with spaces', '  75.2 ', 'USD', '$75.20'],
    ['a negative string', '-5', 'USD', '-$5.00'],
    ['the currency defaults to USD', 412.5, undefined, '$412.50'],
    ['a null currency from the server is USD', 412.5, null, '$412.50'],
    ['a currency that is not text is USD', 412.5, 840, '$412.50'],
    ['a lower-case code', 412.5, 'usd', '$412.50'],
    ['euro', 99.9, 'EUR', '€99.90'],
    ['pound', 1500, 'GBP', '£1,500.00'],
    ['rufiyaa has no symbol of its own here', 1500, 'MVR', 'MVR 1,500.00'],
    ['an unknown code is written before the number', 20, 'XYZ', 'XYZ 20.00'],
    ['a negative amount in a coded currency', -20, 'MVR', '-MVR 20.00'],
    ['a tiny exponent number', 1e-7, 'USD', '$0.00'],
    ['a large exponent-free number', 123456789012, 'USD', '$123,456,789,012.00'],
  ];

  it.each(rows)('%s', (_label, amount, currency, expected) => {
    expect(money(amount as number, currency as string)).toBe(expected);
  });

  const empty: [string, unknown][] = [
    ['null', null],
    ['undefined', undefined],
    ['an empty string', ''],
    ['text', 'free'],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a number too large to hold cents', 1e21],
    ['an object', {}],
  ];

  it.each(empty)('gives an empty string for %s', (_label, amount) => {
    expect(money(amount as number, 'USD')).toBe('');
  });
});
