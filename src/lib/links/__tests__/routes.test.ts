import { FOUNDATION_ROUTES, INBOX_ROUTE, TAB_NAMES, accessCapabilityFor, moduleOfRoute, normalizeAppRoute } from '../routes';

describe('normalizeAppRoute: accepted routes', () => {
  const accepted: [string, string, string][] = [
    ['a module root', '/m/exit_pass', '/m/exit_pass'],
    ['a module detail', '/m/exit_pass/123', '/m/exit_pass/123'],
    ['a deep module path', '/m/employee/hod/birthdays', '/m/employee/hod/birthdays'],
    ['a path with dashes', '/m/exit_pass/security-check', '/m/exit_pass/security-check'],
    ['a staff-style id segment', '/m/wifi/admin/user/TEST0001', '/m/wifi/admin/user/TEST0001'],
    ['a query string', '/m/gate_pass?tab=approvals', '/m/gate_pass?tab=approvals'],
    ['a query string after a path', '/m/hk?remind=morning', '/m/hk?remind=morning'],
    ['a trailing slash (dropped)', '/m/exit_pass/123/', '/m/exit_pass/123'],
    ['a fragment (dropped)', '/m/exit_pass/123#top', '/m/exit_pass/123'],
    ['an empty query (dropped)', '/m/exit_pass/123?', '/m/exit_pass/123'],
    ['surrounding spaces (trimmed)', '  /m/exit_pass/1  ', '/m/exit_pass/1'],
    ['an encoded group name (decoded)', '/%28tabs%29/inbox', '/(tabs)/inbox'],
    ['the home tab', '/(tabs)/home', '/(tabs)/home'],
    ['the feed tab', '/(tabs)/feed', '/(tabs)/feed'],
    ['the apps tab', '/(tabs)/apps', '/(tabs)/apps'],
    ['the inbox tab', '/(tabs)/inbox', '/(tabs)/inbox'],
    ['the me tab', '/(tabs)/me', '/(tabs)/me'],
    ['a tab with a query', '/(tabs)/inbox?row=5', '/(tabs)/inbox?row=5'],
  ];

  it.each(accepted)('accepts %s', (_label, raw, expected) => {
    expect(normalizeAppRoute(raw)).toBe(expected);
  });
});

describe('normalizeAppRoute: refused routes (no open redirect into arbitrary screens)', () => {
  const refused: [string, unknown][] = [
    ['an empty string', ''],
    ['only spaces', '   '],
    ['not text', 42],
    ['null', null],
    ['undefined', undefined],
    ['an object', { route: '/m/x' }],
    ['an absolute https URL', 'https://evil.example.test/m/exit_pass'],
    ['a custom-scheme URL', 'coraflow://m/exit_pass'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a protocol-relative URL', '//evil.example.test/m/x'],
    ['a protocol-relative URL after the prefix', '/m//evil.example.test'],
    ['a backslash path', '/m\\exit_pass'],
    ['a relative path', 'm/exit_pass'],
    ['the root', '/'],
    ['a sign-in screen', '/(auth)/sign-in'],
    ['the PIN screen', '/(auth)/pin'],
    ['the lock screen', '/lock'],
    ['the update screen', '/update-required'],
    ['the web mode screen', '/web'],
    ['the hand-off screen', '/handoff'],
    ['the probe screen', '/probe'],
    ['an unknown top-level screen', '/settings'],
    ['the bare module prefix', '/m'],
    ['the bare module prefix with a slash', '/m/'],
    ['an upper-case prefix', '/M/exit_pass'],
    ['an upper-case module id', '/m/Exit_Pass'],
    ['a module id that starts with a digit', '/m/1pass'],
    ['a module id with a dash', '/m/exit-pass'],
    ['a dot segment', '/m/exit_pass/./1'],
    ['a parent segment', '/m/exit_pass/../../lock'],
    ['an encoded parent segment', '/m/exit_pass/%2e%2e/lock'],
    ['an encoded slash in a segment', '/m/exit_pass/1%2F..%2Flock'],
    ['a doubly encoded value', '/m/exit_pass/%2528x%2529'],
    ['a malformed percent escape', '/m/exit_pass/%E0%A4%A'],
    ['an unfilled :param template', '/m/exit_pass/:id'],
    ['an unfilled [param] template', '/m/exit_pass/[id]'],
    ['a space inside', '/m/exit pass'],
    ['a control character', '/m/exit_pass/1\n2'],
    ['a non-ASCII character', '/m/exit_pass/é'],
    ['an empty segment in the middle', '/m/exit_pass//1'],
    ['an unknown tab', '/(tabs)/settings'],
    ['the tab group alone', '/(tabs)'],
    ['an extra segment after a tab', '/(tabs)/inbox/extra'],
    ['another group', '/(auth)/inbox'],
    ['a query that carries a URL', '/m/exit_pass?next=https://evil.example.test'],
    ['a query that carries an encoded URL', '/m/exit_pass?next=https%3A%2F%2Fevil.example.test'],
    ['a query that carries a protocol-relative URL', '/m/exit_pass?next=//evil.example.test'],
    ['a query with a script tag', '/m/exit_pass?x=<script>'],
    ['a query with a space', '/m/exit_pass?x=a b'],
    ['a very long route', `/m/exit_pass/${'a'.repeat(400)}`],
    ['a very long query', `/m/exit_pass?x=${'a'.repeat(400)}`],
  ];

  it.each(refused)('refuses %s', (_label, raw) => {
    expect(normalizeAppRoute(raw)).toBeNull();
  });
});

describe('moduleOfRoute and accessCapabilityFor', () => {
  it('names the module of a /m/ route', () => {
    expect(moduleOfRoute('/m/exit_pass/123')).toBe('exit_pass');
    expect(moduleOfRoute('/m/hk?remind=morning')).toBe('hk');
    expect(accessCapabilityFor('/m/exit_pass/123')).toBe('exit_pass.access');
  });

  it('names no module for a tab route or for something that is not a route', () => {
    expect(moduleOfRoute('/(tabs)/inbox')).toBeNull();
    expect(accessCapabilityFor('/(tabs)/inbox')).toBeNull();
    expect(moduleOfRoute('nonsense')).toBeNull();
  });
});

describe('foundation routes', () => {
  it('are the five tabs, and the inbox route is one of them', () => {
    expect([...TAB_NAMES]).toEqual(['home', 'feed', 'apps', 'inbox', 'me']);
    expect([...FOUNDATION_ROUTES]).toEqual([
      '/(tabs)/home',
      '/(tabs)/feed',
      '/(tabs)/apps',
      '/(tabs)/inbox',
      '/(tabs)/me',
    ]);
    expect(INBOX_ROUTE).toBe('/(tabs)/inbox');
    for (const route of FOUNDATION_ROUTES) expect(normalizeAppRoute(route)).toBe(route);
  });
});
