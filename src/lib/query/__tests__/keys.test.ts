import { hashKey, matchQuery, partialMatchKey, QueryClient } from '@tanstack/react-query';

import { canonicalId, keys } from '../keys';

// A filter type declared the way this repo declares types: with an interface, which has no index signature.
interface PassFilters {
  status?: string;
  page?: number;
}

describe('keys(module)', () => {
  const k = keys('exit_pass');

  it('builds list, detail and counts keys that start with the module id', () => {
    expect(k.list()).toEqual(['exit_pass', 'list']);
    expect(k.list({ status: 'pending', page: 2 })).toEqual(['exit_pass', 'list', { status: 'pending', page: 2 }]);
    expect(k.detail(7)).toEqual(['exit_pass', 'detail', 7]);
    expect(k.detail('abc')).toEqual(['exit_pass', 'detail', 'abc']);
    expect(k.counts()).toEqual(['exit_pass', 'counts']);
  });

  it('builds custom keys after the module id', () => {
    expect(k.custom('history', 12, { year: 2026 })).toEqual(['exit_pass', 'history', 12, { year: 2026 }]);
    expect(k.custom()).toEqual(['exit_pass']);
  });

  it('has an all() key that every other key of the module falls under', () => {
    expect(k.all()).toEqual(['exit_pass']);
    for (const key of [k.list(), k.list({ a: 1 }), k.detail(1), k.counts(), k.custom('x')]) {
      expect(partialMatchKey(key, k.all())).toBe(true);
    }
  });

  it('never produces a key that starts with another module', () => {
    for (const id of ['feed', 'guest_id', 'wifi']) {
      const m = keys(id);
      for (const key of [m.all(), m.list(), m.list({ q: 'x' }), m.detail(3), m.counts(), m.custom('y', 1)]) {
        expect(key[0]).toBe(id);
      }
    }
  });

  it('treats a missing or empty filter object as no filter, so there is one cache entry for "all rows"', () => {
    expect(k.list(undefined)).toEqual(['exit_pass', 'list']);
    expect(k.list({})).toEqual(['exit_pass', 'list']);
    expect(k.list({ status: undefined })).toEqual(['exit_pass', 'list']);
  });

  it('keeps filter order out of the cache identity', () => {
    expect(hashKey(k.list({ a: 1, b: 2 }))).toBe(hashKey(k.list({ b: 2, a: 1 })));
  });

  it('lets [module, "list"] invalidate every filtered list but not a detail', () => {
    expect(partialMatchKey(k.list({ status: 'pending' }), k.list())).toBe(true);
    expect(partialMatchKey(k.detail(1), k.list())).toBe(false);
    expect(partialMatchKey(keys('feed').list(), k.list())).toBe(false);
  });

  it('accepts a filter object typed with an interface', () => {
    const filters: PassFilters = { status: 'pending' };
    expect(k.list(filters)).toEqual(['exit_pass', 'list', { status: 'pending' }]);
    const none: PassFilters = {};
    expect(k.list(none)).toEqual(['exit_pass', 'list']);
  });

  it('turns a canonical integer string into a number, so a route param matches a numeric notice id', () => {
    expect(k.detail('123')).toEqual(['exit_pass', 'detail', 123]);
    expect(k.detail('0')).toEqual(['exit_pass', 'detail', 0]);
    expect(hashKey(k.detail('5'))).toBe(hashKey(k.detail(5)));

    const client = new QueryClient();
    client.setQueryData(k.detail('123'), { id: 123 });
    const query = client.getQueryCache().find({ queryKey: k.detail('123') })!;
    expect(matchQuery({ queryKey: ['exit_pass', 'detail', 123] }, query)).toBe(true);
    client.clear();
  });

  it('leaves any other string id alone', () => {
    for (const id of ['007', '1e3', '12.5', ' 12', '12 ', '', 'abc', '-0', '+4', '0x10', '99999999999999999999']) {
      expect(canonicalId(id)).toBe(id);
      expect(k.detail(id)).toEqual(['exit_pass', 'detail', id]);
    }
    expect(canonicalId('-4')).toBe(-4);
    expect(canonicalId(7)).toBe(7);
  });

  it('returns the same helper object for the same module', () => {
    expect(keys('exit_pass')).toBe(k);
  });

  it('refuses an empty or non-string module id', () => {
    expect(() => keys('')).toThrow(TypeError);
    expect(() => keys('  ')).toThrow(TypeError);
    expect(() => keys(undefined as unknown as string)).toThrow(TypeError);
    expect(() => keys(5 as unknown as string)).toThrow(TypeError);
  });
});
