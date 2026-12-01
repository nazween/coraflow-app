import { fill, matchPattern } from '../patterns';

describe('matchPattern', () => {
  const hits: [string, string, string, Record<string, string>][] = [
    ['one parameter (the plan example)', '/exitpass/:id', '/exitpass/42', { id: '42' }],
    ['a pattern without parameters', '/tasks', '/tasks', {}],
    ['two parameters', '/trips/:trip/guests/:guest', '/trips/7/guests/TEST0001', { trip: '7', guest: 'TEST0001' }],
    ['the root path', '/', '/', {}],
    ['a trailing slash on the path', '/exitpass/:id', '/exitpass/42/', { id: '42' }],
    ['a trailing slash on the pattern', '/exitpass/:id/', '/exitpass/42', { id: '42' }],
    ['a query string on the path (ignored)', '/exitpass/:id', '/exitpass/42?tab=approvals', { id: '42' }],
    ['a fragment on the path (ignored)', '/exitpass/:id', '/exitpass/42#top', { id: '42' }],
    ['an encoded value (decoded)', '/exitpass/:id', '/exitpass/a%20b', { id: 'a b' }],
    ['underscores and digits in a parameter name', '/x/:item_2', '/x/9', { item_2: '9' }],
  ];

  it.each(hits)('matches %s', (_label, pattern, path, expected) => {
    expect(matchPattern(pattern, path)).toEqual(expected);
  });

  it('returns {id:"42"} for the plan example', () => {
    expect(matchPattern('/exitpass/:id', '/exitpass/42')).toEqual({ id: '42' });
  });

  const misses: [string, string, unknown][] = [
    ['a different literal segment', '/exitpass/:id', '/tasks/42'],
    ['an extra segment', '/exitpass/:id', '/exitpass/42/edit'],
    ['a missing segment (an empty parameter)', '/exitpass/:id', '/exitpass/'],
    ['no segment at all', '/exitpass/:id', '/exitpass'],
    ['an empty segment in the middle', '/exitpass/:id', '//exitpass/42'],
    ['an empty segment before the value', '/exitpass/:id', '/exitpass//42'],
    ['a path without a leading slash', '/exitpass/:id', 'exitpass/42'],
    ['a malformed percent escape', '/exitpass/:id', '/exitpass/%E0%A4%A'],
    ['a colon that is not a whole segment', '/exit:id', '/exit42'],
    ['a literal that differs in case', '/Exitpass/:id', '/exitpass/42'],
    ['a prototype-polluting parameter name', '/x/:__proto__', '/x/1'],
    ['a path that is not text', '/exitpass/:id', undefined],
    ['a path that is a number', '/exitpass/:id', 42],
  ];

  it.each(misses)('does not match %s', (_label, pattern, path) => {
    expect(matchPattern(pattern, path as string)).toBeNull();
  });

  it('never throws for a pattern that is not text', () => {
    expect(matchPattern(undefined as unknown as string, '/x')).toBeNull();
  });
});

describe('fill', () => {
  it('fills the plan example', () => {
    expect(fill('/m/exit_pass/:id', { id: '42' })).toBe('/m/exit_pass/42');
  });

  it('fills several parameters and accepts numbers', () => {
    expect(fill('/m/trip/:trip/guest/:guest', { trip: 7, guest: 'TEST0001' })).toBe('/m/trip/7/guest/TEST0001');
  });

  it('leaves a pattern without parameters as it is', () => {
    expect(fill('/m/task', {})).toBe('/m/task');
  });

  it('keeps a literal query string and never substitutes inside it', () => {
    expect(fill('/m/hk?remind=:slot', { slot: 'x' })).toBe('/m/hk?remind=:slot');
    expect(fill('/m/gate_pass/:id?tab=approvals', { id: '3' })).toBe('/m/gate_pass/3?tab=approvals');
  });

  it('encodes a value so that it cannot add path segments or a query', () => {
    expect(fill('/m/x/:id', { id: 'a b' })).toBe('/m/x/a%20b');
    expect(fill('/m/x/:id', { id: '../admin' })).toBe('/m/x/..%2Fadmin');
    expect(fill('/m/x/:id', { id: '1?x=2#y' })).toBe('/m/x/1%3Fx%3D2%23y');
  });

  it('throws on a missing or empty value, so that a broken manifest is found at once', () => {
    expect(() => fill('/m/exit_pass/:id', {})).toThrow(/:id/);
    expect(() => fill('/m/exit_pass/:id', { id: '' })).toThrow(/:id/);
  });

  it('does not read inherited properties as values', () => {
    expect(() => fill('/m/x/:toString', {})).toThrow(/:toString/);
  });

  it('is the inverse of matchPattern for a web path mapped to an app route', () => {
    const params = matchPattern('/exitpass/:id', '/exitpass/42');
    expect(params).not.toBeNull();
    expect(fill('/m/exit_pass/:id', params as Record<string, string>)).toBe('/m/exit_pass/42');
  });
});
