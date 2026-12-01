import { serializeQuery } from '../query';

describe('serializeQuery', () => {
  it('returns an empty string for nothing', () => {
    expect(serializeQuery(undefined)).toBe('');
    expect(serializeQuery({})).toBe('');
  });

  it('writes scalars as key=value and encodes both sides', () => {
    expect(serializeQuery({ limit: 25, q: 'room 12 & more', name: 'a/b?c' })).toBe(
      'limit=25&q=room%2012%20%26%20more&name=a%2Fb%3Fc',
    );
  });

  it('writes booleans as 1 and 0, which is what the portal validation accepts', () => {
    expect(serializeQuery({ unread: true, archived: false })).toBe('unread=1&archived=0');
  });

  it('skips undefined, null, empty arrays and non-finite numbers but keeps an empty string', () => {
    expect(serializeQuery({ a: undefined, b: null, c: [], d: Number.NaN, e: Infinity, f: '' })).toBe('f=');
  });

  it('writes arrays as key[]=v', () => {
    expect(serializeQuery({ ids: [1, 2, 3], status: ['open', 'closed'] })).toBe(
      'ids[]=1&ids[]=2&ids[]=3&status[]=open&status[]=closed',
    );
  });

  it('writes nested objects as key[sub]=v and arrays of objects by index', () => {
    expect(serializeQuery({ filter: { status: 'open', depts: ['a', 'b'] } })).toBe(
      'filter[status]=open&filter[depts][]=a&filter[depts][]=b',
    );
    expect(serializeQuery({ rows: [{ id: 1 }, { id: 2 }] })).toBe('rows[0][id]=1&rows[1][id]=2');
  });

  it('keeps the order of the keys', () => {
    expect(serializeQuery({ z: 1, a: 2 })).toBe('z=1&a=2');
  });
});
