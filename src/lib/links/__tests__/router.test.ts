import { matchPattern, fill } from '../patterns';
import { resolveLink } from '../router';
import type { LinkDeps, LinkInput, LinkResult } from '../types';

const HOST = 'https://portal.coracoraresorts.com';

// A stand-in for the module registry: web path patterns and the app routes they open.
const WEB_LINKS: { web: string; app: string }[] = [
  { web: '/exitpass', app: '/m/exit_pass' },
  { web: '/exitpass/:id', app: '/m/exit_pass/:id' },
  { web: '/tasks', app: '/m/task' },
  { web: '/notifications', app: '/(tabs)/inbox' },
  { web: '/home', app: '/(tabs)/home' },
  { web: '/wifi', app: '/m/wifi' },
  { web: '/score-predictor/:rest', app: '/m/league' },
  // Manifests that name a route the app must refuse: the router validates what the registry hands back.
  { web: '/evil', app: 'https://evil.example.test/' },
  { web: '/lockme', app: '/lock' },
  { web: '/unknownmodule', app: '/m/not_a_module' },
];

function fakeDeps(overrides: Partial<LinkDeps> = {}): LinkDeps & { resolveWebUrl: jest.Mock; can: jest.Mock } {
  const resolveWebUrl = jest.fn((url: string): string | null => {
    // Like a manifest whose app(params) reads the query (the registry passes query values to app()).
    const logStatus = /^\/housekeeping\/admin\/log-status(?:\?(.*))?$/.exec(url);
    if (logStatus) return `/m/housekeeping/log_status${logStatus[1] ? `?${logStatus[1]}` : ''}`;
    for (const link of WEB_LINKS) {
      const params = matchPattern(link.web, url);
      if (params) return fill(link.app, params);
    }
    return null;
  });
  const can = jest.fn((cap: string) => cap !== 'not_a_module.access');
  return { resolveWebUrl, can, ...overrides } as LinkDeps & { resolveWebUrl: jest.Mock; can: jest.Mock };
}

const route = (r: string): LinkResult => ({ route: r });
const FALLBACK: LinkResult = { fallback: 'inbox' };
const IGNORED: LinkResult = { ignored: true };
const fallbackFor = (notificationId: string): LinkResult => ({ fallback: 'inbox', notificationId });

describe('resolveLink: universal links (https://portal.coracoraresorts.com/a/<route>)', () => {
  const table: [string, string, LinkResult][] = [
    ['a module detail', `${HOST}/a/m/exit_pass/123`, route('/m/exit_pass/123')],
    ['a module root', `${HOST}/a/m/task`, route('/m/task')],
    ['a query string', `${HOST}/a/m/gate_pass?tab=approvals`, route('/m/gate_pass?tab=approvals')],
    ['a fragment (dropped)', `${HOST}/a/m/exit_pass/123#top`, route('/m/exit_pass/123')],
    ['a trailing slash', `${HOST}/a/m/exit_pass/123/`, route('/m/exit_pass/123')],
    ['a tab', `${HOST}/a/(tabs)/inbox`, route('/(tabs)/inbox')],
    ['an encoded tab', `${HOST}/a/%28tabs%29/inbox`, route('/(tabs)/inbox')],
    ['an upper-case scheme and host', 'HTTPS://PORTAL.CORACORARESORTS.COM/a/m/task', route('/m/task')],
    ['the path alone', '/a/m/exit_pass/1', route('/m/exit_pass/1')],
    ['a deep route', `${HOST}/a/m/employee/hod/birthdays`, route('/m/employee/hod/birthdays')],
  ];

  it.each(table)('opens %s', (_label, input, expected) => {
    expect(resolveLink(input, fakeDeps())).toEqual(expected);
  });

  const refused: [string, string, LinkResult][] = [
    ['a route the app does not have', `${HOST}/a/lock`, FALLBACK],
    ['the sign-in screen', `${HOST}/a/(auth)/sign-in`, FALLBACK],
    ['an external URL after the prefix', `${HOST}/a/https://evil.example.test`, FALLBACK],
    ['a dot segment', `${HOST}/a/../lock`, FALLBACK],
    ['another host', 'https://evil.example.test/a/m/exit_pass/1', FALLBACK],
    ['a host that only starts like the portal', 'https://portal.coracoraresorts.com.evil.example.test/a/m/task', FALLBACK],
    ['a user-info trick', 'https://portal.coracoraresorts.com@evil.example.test/a/m/task', FALLBACK],
    ['another port', 'https://portal.coracoraresorts.com:8443/a/m/task', FALLBACK],
    ['plain http', 'http://portal.coracoraresorts.com/a/m/task', FALLBACK],
    ['an ftp URL', 'ftp://portal.coracoraresorts.com/a/m/task', FALLBACK],
    ['a javascript URL', 'javascript:alert(1)', FALLBACK],
    ['a data URL', 'data:text/html;base64,AAAA', FALLBACK],
  ];

  it.each(refused)('does not open %s', (_label, input, expected) => {
    expect(resolveLink(input, fakeDeps())).toEqual(expected);
  });

  it.each([
    ['the prefix alone', `${HOST}/a`],
    ['the prefix with a slash', `${HOST}/a/`],
    ['the prefix with a query only', `${HOST}/a?x=1`],
    ['the sign-in callback', `${HOST}/a/signin?code=abc123`],
  ])('ignores %s (nothing to route)', (_label, input) => {
    expect(resolveLink(input, fakeDeps())).toEqual(IGNORED);
  });
});

describe('resolveLink: the coraflow:// scheme', () => {
  const table: [string, string, LinkResult][] = [
    ['a module detail', 'coraflow://m/exit_pass/123', route('/m/exit_pass/123')],
    ['three slashes (the form expo-linking builds)', 'coraflow:///m/exit_pass/123', route('/m/exit_pass/123')],
    ['one slash', 'coraflow:/m/exit_pass/123', route('/m/exit_pass/123')],
    ['a tab', 'coraflow://(tabs)/inbox', route('/(tabs)/inbox')],
    ['a query string', 'coraflow://m/gate_pass?tab=approvals', route('/m/gate_pass?tab=approvals')],
    ['an upper-case scheme', 'CORAFLOW://m/task', route('/m/task')],
  ];

  it.each(table)('opens %s', (_label, input, expected) => {
    expect(resolveLink(input, fakeDeps())).toEqual(expected);
  });

  it.each([
    ['the sign-in callback with a code', 'coraflow://signin?code=abc123'],
    ['the sign-in callback with three slashes', 'coraflow:///signin?code=abc123'],
    ['the sign-in callback without a query', 'coraflow://signin'],
    ['the sign-in callback in another case', 'coraflow://SignIn?code=abc123'],
    ['a sign-in callback with a path', 'coraflow://signin/done?code=abc123'],
    ['no route at all', 'coraflow://'],
    ['no route, three slashes', 'coraflow:///'],
    ['a query and no route', 'coraflow://?x=1'],
  ])('ignores %s', (_label, input) => {
    const deps = fakeDeps();
    expect(resolveLink(input, deps)).toEqual(IGNORED);
    expect(deps.resolveWebUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['a screen the app does not link to', 'coraflow://lock'],
    ['a name that is not a route', 'coraflow://home'],
    ['the module prefix alone', 'coraflow://m'],
    ['a dot segment', 'coraflow://m/../lock'],
    ['an encoded slash pair', 'coraflow://%2F%2Fevil.example.test'],
    ['an external URL', 'coraflow://https://evil.example.test'],
  ])('falls back for %s', (_label, input) => {
    expect(resolveLink(input, fakeDeps())).toEqual(FALLBACK);
  });
});

describe('resolveLink: bare web paths (through the injected resolveWebUrl)', () => {
  const table: [string, string, LinkResult][] = [
    ['a list page', '/tasks', route('/m/task')],
    ['another list page', '/exitpass', route('/m/exit_pass')],
    ['a detail page with a parameter', '/exitpass/42', route('/m/exit_pass/42')],
    ['a trailing slash', '/exitpass/42/', route('/m/exit_pass/42')],
    ['a query string the manifest does not read', '/tasks?filter=open', route('/m/task')],
    [
      'a query string the manifest reads (housekeeping log reminder)',
      '/housekeeping/admin/log-status?date=2026-11-23&slot=morning',
      route('/m/housekeeping/log_status?date=2026-11-23&slot=morning'),
    ],
    ['a fragment (dropped)', '/tasks#top', route('/m/task')],
    ['the old web page that opens the inbox', '/notifications', route('/(tabs)/inbox')],
    ['the old home page', '/home', route('/(tabs)/home')],
    ['a rest segment (the league redirect)', '/score-predictor/anything', route('/m/league')],
    ['an app route written as a bare path', '/m/exit_pass/5', route('/m/exit_pass/5')],
    ['a tab written as a bare path', '/(tabs)/me', route('/(tabs)/me')],
    ['a portal URL that is not an app link', `${HOST}/tasks`, route('/m/task')],
    ['a portal URL with a query', `${HOST}/exitpass/42?x=1`, route('/m/exit_pass/42')],
    ['a portal URL with a rest segment (old league link)', `${HOST}/score-predictor/anything`, route('/m/league')],
  ];

  it.each(table)('maps %s', (_label, input, expected) => {
    expect(resolveLink(input, fakeDeps())).toEqual(expected);
  });

  it('hands resolveWebUrl the cleaned path with its query: no fragment, no trailing slash', () => {
    const deps = fakeDeps();
    resolveLink('/exitpass/42/?x=1#y', deps);
    expect(deps.resolveWebUrl).toHaveBeenCalledTimes(1);
    expect(deps.resolveWebUrl).toHaveBeenCalledWith('/exitpass/42?x=1');
  });

  it('hands resolveWebUrl the query of a push url, so the manifest can read it', () => {
    const deps = fakeDeps();
    const data = { url: '/housekeeping/admin/log-status?date=2026-11-23&slot=morning', notification_id: '4' };
    expect(resolveLink(data, deps)).toEqual(route('/m/housekeeping/log_status?date=2026-11-23&slot=morning'));
    expect(deps.resolveWebUrl).toHaveBeenCalledWith('/housekeeping/admin/log-status?date=2026-11-23&slot=morning');
  });

  it('drops a query that fails the light check and still maps the path', () => {
    const deps = fakeDeps();
    expect(resolveLink('/tasks?q=a\\b', deps)).toEqual(route('/m/task'));
    expect(deps.resolveWebUrl).toHaveBeenCalledWith('/tasks');
  });

  it('still validates what the registry builds from a query', () => {
    const deps = fakeDeps();
    expect(resolveLink('/housekeeping/admin/log-status?next=https://evil.example.test', deps)).toEqual(FALLBACK);
    expect(resolveLink('/housekeeping/admin/log-status?next=%2F%2Fevil.example.test', deps)).toEqual(FALLBACK);
  });

  const refused: [string, string][] = [
    ['an unknown web path', '/unknown'],
    ['a web path whose manifest names an external URL', '/evil'],
    ['a web path whose manifest names a screen the app refuses', '/lockme'],
    ['a protocol-relative URL', '//evil.example.test/tasks'],
    ['a dot segment', '/tasks/../lock'],
    ['a backslash', '/tasks\\x'],
    ['a path without a leading slash', 'tasks'],
    ['a web path with a space', '/tas ks'],
    ['an app route the app does not have', '/lock'],
    ['the universal prefix with a screen the app does not have', '/a/lock'],
  ];

  it.each(refused)('falls back for %s', (_label, input) => {
    expect(resolveLink(input, fakeDeps())).toEqual(FALLBACK);
  });

  it('does not call resolveWebUrl for input that cannot be a web path', () => {
    for (const input of ['//evil.example.test/tasks', '/tasks/../lock', 'tasks', 'https://evil.example.test/tasks', '/m/exit_pass/5']) {
      const deps = fakeDeps();
      resolveLink(input, deps);
      expect(deps.resolveWebUrl).not.toHaveBeenCalled();
    }
  });

  it('ignores an empty string and spaces', () => {
    expect(resolveLink('', fakeDeps())).toEqual(IGNORED);
    expect(resolveLink('   ', fakeDeps())).toEqual(IGNORED);
  });

  it('falls back when resolveWebUrl throws or answers something that is not a route', () => {
    const throwing = fakeDeps({
      resolveWebUrl: jest.fn(() => {
        throw new Error('registry broke');
      }),
    });
    expect(resolveLink('/tasks', throwing)).toEqual(FALLBACK);

    for (const answer of [undefined, null, '', 42, {}]) {
      const deps = fakeDeps({ resolveWebUrl: jest.fn(() => answer as unknown as string) });
      expect(resolveLink('/tasks', deps)).toEqual(FALLBACK);
    }
  });
});

describe('resolveLink: push data {route?, url?, type?, notification_id?}', () => {
  it('lets data.route win over data.url, and does not ask the registry', () => {
    const deps = fakeDeps();
    const result = resolveLink({ route: '/m/exit_pass/42', url: '/tasks', type: 'exit_pass_new', notification_id: '7' }, deps);
    expect(result).toEqual(route('/m/exit_pass/42'));
    expect(deps.resolveWebUrl).not.toHaveBeenCalled();
  });

  it('keeps a query string on data.route', () => {
    expect(resolveLink({ route: '/m/hk?remind=morning' }, fakeDeps())).toEqual(route('/m/hk?remind=morning'));
  });

  it('accepts a tab as data.route', () => {
    expect(resolveLink({ route: '/(tabs)/inbox', notification_id: '1' }, fakeDeps())).toEqual(route('/(tabs)/inbox'));
  });

  const byUrl: [string, Record<string, unknown>, LinkResult][] = [
    ['a web path', { url: '/exitpass', type: 'exit_pass_approved' }, route('/m/exit_pass')],
    ['a web path with an id', { url: '/exitpass/42' }, route('/m/exit_pass/42')],
    ['the web path of the tasks page', { url: '/tasks', type: 'task_assigned', notification_id: '5' }, route('/m/task')],
    ['an absolute portal URL', { url: `${HOST}/tasks` }, route('/m/task')],
    ['a universal link in url', { url: `${HOST}/a/m/exit_pass/4` }, route('/m/exit_pass/4')],
    ['an empty route and a web path', { route: '', url: '/tasks' }, route('/m/task')],
    ['a null route and a web path', { route: null, url: '/tasks' }, route('/m/task')],
    ['a route that is not text and a web path', { route: 12, url: '/tasks' }, route('/m/task')],
    ['an invalid route and a good web path', { route: '/evil', url: '/tasks' }, route('/m/task')],
    ['an external route and a good web path', { route: 'https://evil.example.test', url: '/tasks' }, route('/m/task')],
    ['a screen the app refuses as route and a good web path', { route: '/lock', url: '/tasks' }, route('/m/task')],
  ];

  it.each(byUrl)('maps %s', (_label, data, expected) => {
    expect(resolveLink(data, fakeDeps())).toEqual(expected);
  });

  it('falls back to the inbox with the notification id when the url is unknown', () => {
    expect(resolveLink({ url: '/unknown', type: 'something_new', notification_id: '77' }, fakeDeps())).toEqual(fallbackFor('77'));
  });

  it('accepts a number as the notification id and hands it back as text', () => {
    expect(resolveLink({ url: '/unknown', notification_id: 77 }, fakeDeps())).toEqual(fallbackFor('77'));
  });

  it('falls back when there is nothing to route', () => {
    expect(resolveLink({}, fakeDeps())).toEqual(FALLBACK);
    expect(resolveLink({ route: null, url: null }, fakeDeps())).toEqual(FALLBACK);
    expect(resolveLink({ type: 'x', notification_id: '5' }, fakeDeps())).toEqual(fallbackFor('5'));
  });

  it('falls back when both route and url are refused', () => {
    expect(resolveLink({ route: 'https://evil.example.test', url: 'https://evil.example.test/x', notification_id: '9' }, fakeDeps())).toEqual(
      fallbackFor('9'),
    );
  });

  it('does not route a sign-in callback carried in url', () => {
    expect(resolveLink({ url: 'coraflow://signin?code=abc', notification_id: '3' }, fakeDeps())).toEqual(fallbackFor('3'));
  });

  it.each([
    ['an empty id', ''],
    ['an id with markup', '<b>1</b>'],
    ['an id that is too long', 'a'.repeat(100)],
    ['an object', {}],
    ['a negative number', -3],
    ['a fraction', 1.5],
    ['not a number', Number.NaN],
    ['null', null],
  ])('leaves a notification id out when it is %s', (_label, id) => {
    expect(resolveLink({ url: '/unknown', notification_id: id }, fakeDeps())).toEqual(FALLBACK);
  });

  it('ignores every other key', () => {
    const data = { url: '/tasks', task_id: '3', exit_pass_id: '8', click_action: 'OPEN_APP', title: 'x' };
    expect(resolveLink(data, fakeDeps())).toEqual(route('/m/task'));
  });

  it('never throws, even when reading the data throws', () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error('boom');
        },
      },
    );
    expect(resolveLink(hostile as unknown as LinkInput, fakeDeps())).toEqual(FALLBACK);
  });
});

describe('resolveLink: input that is not a link', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['a boolean', true],
    ['an array', ['/tasks']],
  ])('ignores %s', (_label, input) => {
    expect(resolveLink(input as unknown as LinkInput, fakeDeps())).toEqual(IGNORED);
  });
});

describe('resolveLink: capabilities (can)', () => {
  const only = (...granted: string[]) => fakeDeps({ can: jest.fn((cap: string) => granted.includes(cap)) });

  it('asks for <module>.access of the module in a /m/ route', () => {
    const deps = only('exit_pass.access');
    expect(resolveLink({ route: '/m/exit_pass/42' }, deps)).toEqual(route('/m/exit_pass/42'));
    expect(deps.can).toHaveBeenCalledWith('exit_pass.access');
  });

  it('falls back when the person may not open the module, and keeps the notification id', () => {
    expect(resolveLink({ route: '/m/exit_pass/42', notification_id: '8' }, only('task.access'))).toEqual(fallbackFor('8'));
  });

  it('tries the url when the route is forbidden and the url leads somewhere allowed', () => {
    expect(resolveLink({ route: '/m/exit_pass/42', url: '/tasks' }, only('task.access'))).toEqual(route('/m/task'));
  });

  it('checks universal links, scheme links and mapped web paths the same way', () => {
    const deps = only('task.access');
    expect(resolveLink(`${HOST}/a/m/exit_pass/1`, deps)).toEqual(FALLBACK);
    expect(resolveLink('coraflow://m/exit_pass/1', deps)).toEqual(FALLBACK);
    expect(resolveLink('/exitpass/1', deps)).toEqual(FALLBACK);
    expect(resolveLink(`${HOST}/a/m/task`, deps)).toEqual(route('/m/task'));
    expect(resolveLink('coraflow://m/task', deps)).toEqual(route('/m/task'));
    expect(resolveLink('/tasks', deps)).toEqual(route('/m/task'));
  });

  it('does not check tab routes: the tabs belong to every signed-in person', () => {
    const deps = only();
    expect(resolveLink({ route: '/(tabs)/inbox' }, deps)).toEqual(route('/(tabs)/inbox'));
    expect(resolveLink('/notifications', deps)).toEqual(route('/(tabs)/inbox'));
    expect(deps.can).not.toHaveBeenCalled();
  });

  it('treats a module the person has no key for (or that does not exist) as forbidden', () => {
    expect(resolveLink('/unknownmodule', fakeDeps())).toEqual(FALLBACK);
    expect(resolveLink({ route: '/m/not_a_module/1' }, fakeDeps())).toEqual(FALLBACK);
  });

  it('treats a can that throws, or answers something other than true, as forbidden', () => {
    const throwing = fakeDeps({
      can: jest.fn(() => {
        throw new Error('caps not loaded');
      }),
    });
    expect(resolveLink({ route: '/m/task' }, throwing)).toEqual(FALLBACK);
    const sloppy = fakeDeps({ can: jest.fn(() => 'yes' as unknown as boolean) });
    expect(resolveLink({ route: '/m/task' }, sloppy)).toEqual(FALLBACK);
  });

  it('checks nothing when can is not given, but still validates the route', () => {
    const deps: LinkDeps = { resolveWebUrl: fakeDeps().resolveWebUrl };
    expect(resolveLink({ route: '/m/exit_pass/42' }, deps)).toEqual(route('/m/exit_pass/42'));
    expect(resolveLink({ route: '/lock' }, deps)).toEqual(FALLBACK);
  });
});

describe('resolveLink: results are plain and minimal', () => {
  it('uses only the documented keys', () => {
    expect(Object.keys(resolveLink('/tasks', fakeDeps()))).toEqual(['route']);
    expect(Object.keys(resolveLink('/unknown', fakeDeps()))).toEqual(['fallback']);
    expect(Object.keys(resolveLink({ url: '/unknown', notification_id: '1' }, fakeDeps())).sort()).toEqual(['fallback', 'notificationId']);
    expect(Object.keys(resolveLink('coraflow://signin?code=x', fakeDeps()))).toEqual(['ignored']);
  });
});
