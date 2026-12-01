import { PORTAL_HOSTS, parseLinkString, readNotificationId } from '../parse';

describe('parseLinkString', () => {
  const table: [string, string, unknown][] = [
    ['an empty string', '', { kind: 'ignored' }],
    ['a universal link', 'https://portal.coracoraresorts.com/a/m/exit_pass/1?x=2#y', { kind: 'app', candidate: '/m/exit_pass/1?x=2' }],
    ['a universal link without a path', 'https://portal.coracoraresorts.com/a', { kind: 'ignored' }],
    ['a portal URL outside the prefix', 'https://portal.coracoraresorts.com/tasks/?x=1#y', { kind: 'web', path: '/tasks?x=1' }],
    ['the portal root', 'https://portal.coracoraresorts.com', { kind: 'web', path: '/' }],
    ['the portal root with a query', 'https://portal.coracoraresorts.com?x=1', { kind: 'web', path: '/?x=1' }],
    ['a scheme link', 'coraflow://m/exit_pass/1?x=2', { kind: 'app', candidate: '/m/exit_pass/1?x=2' }],
    ['the sign-in callback', 'coraflow://signin?code=abc', { kind: 'ignored' }],
    ['a bare app route', '/m/exit_pass/1', { kind: 'app', candidate: '/m/exit_pass/1' }],
    ['a bare tab route', '/(tabs)/inbox', { kind: 'app', candidate: '/(tabs)/inbox' }],
    ['a bare web path', '/exitpass/1/?x=2', { kind: 'web', path: '/exitpass/1?x=2' }],
    [
      'a web path whose query the registry needs',
      '/housekeeping/admin/log-status?date=2026-11-23&slot=morning',
      { kind: 'web', path: '/housekeeping/admin/log-status?date=2026-11-23&slot=morning' },
    ],
    ['a web path with an empty query', '/tasks?', { kind: 'web', path: '/tasks' }],
    ['a web path with a fragment only', '/tasks#top', { kind: 'web', path: '/tasks' }],
    ['a web path whose query has a space (query dropped)', '/tasks?q=a b', { kind: 'web', path: '/tasks' }],
    ['a web path whose query has a backslash (query dropped)', '/tasks?q=a\\b', { kind: 'web', path: '/tasks' }],
    ['a web path whose query is too long (query dropped)', `/tasks?q=${'a'.repeat(400)}`, { kind: 'web', path: '/tasks' }],
    ['a bare universal path', '/a/m/task', { kind: 'app', candidate: '/m/task' }],
    ['the root path', '/', { kind: 'web', path: '/' }],
    ['another host', 'https://evil.example.test/a/m/task', { kind: 'invalid' }],
    ['an unknown scheme', 'javascript:alert(1)', { kind: 'invalid' }],
    ['text without a slash', 'tasks', { kind: 'invalid' }],
    ['a web path with a dot segment', '/tasks/../x', { kind: 'invalid' }],
    ['a web path with a double slash', '//evil.example.test', { kind: 'invalid' }],
    ['a web path with a control character', '/tasks\n/x', { kind: 'invalid' }],
    ['a web path that is far too long', `/${'a'.repeat(400)}`, { kind: 'invalid' }],
  ];

  it.each(table)('reads %s', (_label, input, expected) => {
    expect(parseLinkString(input)).toEqual(expected);
  });

  it('knows only the production portal host', () => {
    expect([...PORTAL_HOSTS]).toEqual(['portal.coracoraresorts.com']);
  });
});

describe('readNotificationId', () => {
  it.each([
    ['7', '7'],
    [' 7 ', '7'],
    [7, '7'],
    [0, '0'],
    ['abc_DEF-9', 'abc_DEF-9'],
  ])('reads %p as %p', (input, expected) => {
    expect(readNotificationId(input)).toBe(expected);
  });

  it.each([[''], ['   '], ['a b'], ['<x>'], ['a'.repeat(65)], [-1], [1.5], [Number.NaN], [Infinity], [null], [undefined], [{}], [[]], [true]])(
    'refuses %p',
    (input) => {
      expect(readNotificationId(input)).toBeUndefined();
    },
  );
});
