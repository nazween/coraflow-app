import { createCaps } from '../caps';
import { defaultNoticeKeys, GROUP_ORDER, GROUP_TITLES, ModuleRegistryError, createRegistry } from '../registry';
import { fakeComponent, fakeManifest } from '../testing';
import type { Capability, ChangeNotice, InboxCounts, ModuleManifest } from '../types';

const notice = (overrides: Partial<ChangeNotice> = {}): ChangeNotice => ({
  module: 'exit_pass',
  entity: 'pass',
  id: 123,
  action: 'approved',
  version: 4711,
  ...overrides,
});

const counts = (map: Record<string, number> = {}, badge = 0): InboxCounts => ({ counts: map, badge, rows: [] });

/** A registry that throws on a bad manifest, whatever the build mode. */
const strict = (manifests: readonly ModuleManifest[]) => createRegistry(manifests, { strict: true });

describe('createRegistry validation', () => {
  it('accepts valid manifests, including a module with a tab and no launcher entry under /m/', () => {
    const registry = strict([
      fakeManifest('exit_pass'),
      fakeManifest('home', { entry: '/(tabs)/home', tab: { slot: 'home', component: fakeComponent() } }),
      fakeManifest('feed', { entry: '/feed', tab: { slot: 'feed', component: fakeComponent() } }),
      fakeManifest('wifi', { entry: '/m/wifi/requests' }),
    ]);
    expect(registry.modules.map((m) => m.id).sort()).toEqual(['exit_pass', 'feed', 'home', 'wifi']);
    expect(registry.issues).toEqual([]);
  });

  it('rejects a duplicate id', () => {
    expect(() => strict([fakeManifest('exit_pass'), fakeManifest('exit_pass', { order: 5 })])).toThrow(
      /exit_pass.*already/i,
    );
  });

  it('requires the entry to start with /m/<id>', () => {
    expect(() => strict([fakeManifest('exit_pass', { entry: '/m/gate_pass' })])).toThrow(/entry/);
    expect(() => strict([fakeManifest('exit_pass', { entry: '/exit_pass' })])).toThrow(/entry/);
    expect(() => strict([fakeManifest('exit_pass', { entry: '' })])).toThrow(/entry/);
  });

  it('accepts /m/<id> followed by a path, a query or a fragment, but not a longer id', () => {
    for (const entry of ['/m/exit_pass', '/m/exit_pass/pending', '/m/exit_pass?tab=1', '/m/exit_pass#top']) {
      expect(() => strict([fakeManifest('exit_pass', { entry })])).not.toThrow();
    }
    expect(() => strict([fakeManifest('exit_pass', { entry: '/m/exit_pass_admin' })])).toThrow(/entry/);
    expect(() => strict([fakeManifest('exit_pass', { entry: '/m/exit_passes' })])).toThrow(/entry/);
  });

  it('accepts a tab route as the entry only for a module that has that tab', () => {
    const tab = { slot: 'inbox' as const, component: fakeComponent() };
    expect(() => strict([fakeManifest('notification', { entry: '/(tabs)/inbox', tab })])).not.toThrow();
    expect(() => strict([fakeManifest('notification', { entry: '/inbox', tab })])).not.toThrow();
    // The wrong tab, and a tab route on a module without a tab.
    expect(() => strict([fakeManifest('notification', { entry: '/(tabs)/home', tab })])).toThrow(/entry/);
    expect(() => strict([fakeManifest('notification', { entry: '/(tabs)/inbox' })])).toThrow(/entry/);
  });

  it('requires menuCap to be "<id>.menu"', () => {
    expect(() => strict([fakeManifest('exit_pass', { menuCap: 'exit_pass.access' })])).toThrow(/menuCap/);
    expect(() => strict([fakeManifest('exit_pass', { menuCap: 'gate_pass.menu' })])).toThrow(/menuCap/);
  });

  it('allows at most one module per tab slot', () => {
    const a = fakeManifest('feed', { entry: '/(tabs)/feed', tab: { slot: 'feed', component: fakeComponent() } });
    const b = fakeManifest('feed_two', { tab: { slot: 'feed', component: fakeComponent() } });
    expect(() => strict([a, b])).toThrow(/feed_two.*slot "feed".*feed/s);
  });

  it('checks the id format, title, icon, group, order and the optional parts', () => {
    expect(() => strict([fakeManifest('Exit Pass')])).toThrow(/id/);
    expect(() => strict([fakeManifest('')])).toThrow(/id/);
    expect(() => strict([fakeManifest('a', { title: '  ' })])).toThrow(/title/);
    expect(() => strict([fakeManifest('a', { icon: '' })])).toThrow(/icon/);
    expect(() => strict([fakeManifest('a', { group: 'misc' as ModuleManifest['group'] })])).toThrow(/group/);
    expect(() => strict([fakeManifest('a', { order: Number.NaN })])).toThrow(/order/);
    expect(() => strict([fakeManifest('a', { keywords: [1] as unknown as string[] })])).toThrow(/keywords/);
    expect(() =>
      strict([fakeManifest('a', { tab: { slot: 'apps' as 'home', component: fakeComponent() }, entry: '/(tabs)/apps' })]),
    ).toThrow(/tab/);
    expect(() =>
      strict([fakeManifest('a', { inbox: { title: 'A', cap: 'nodot' as Capability, count: () => 0, component: fakeComponent() } })]),
    ).toThrow(/inbox/);
    expect(() => strict([fakeManifest('a', { quickAction: { key: '', cap: 'a.create', route: '/m/a/new' } })])).toThrow(
      /quickAction/,
    );
    expect(() => strict([fakeManifest('a', { links: [{ web: 'a', app: () => '/m/a' }] })])).toThrow(/links/);
    expect(() => strict([fakeManifest('a', { onNotice: 'x' as unknown as ModuleManifest['onNotice'] })])).toThrow(
      /onNotice/,
    );
  });

  it('reports every problem of every bad manifest in one error', () => {
    let caught: unknown;
    try {
      strict([
        fakeManifest('one', { menuCap: 'one.access', entry: '/x' }),
        fakeManifest('two'),
        fakeManifest('two'),
      ]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ModuleRegistryError);
    const error = caught as ModuleRegistryError;
    expect(error.issues).toHaveLength(3);
    expect(error.message).toMatch(/menuCap/);
    expect(error.message).toMatch(/entry/);
    expect(error.message).toMatch(/two/);
  });

  it('throws on non-objects instead of crashing in the validator', () => {
    expect(() => strict([null as unknown as ModuleManifest])).toThrow(ModuleRegistryError);
  });
});

describe('createRegistry in production mode', () => {
  it('skips a bad manifest with a console warning and keeps the others', () => {
    const warn = jest.fn();
    const registry = createRegistry(
      [fakeManifest('good'), fakeManifest('bad', { menuCap: 'bad.access' }), fakeManifest('fine')],
      { strict: false, warn },
    );
    expect(registry.modules.map((m) => m.id)).toEqual(['fine', 'good']);
    expect(registry.has('bad')).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/bad.*menuCap/s);
    expect(registry.issues).toHaveLength(1);
  });

  it('keeps the first of two modules with the same id or the same tab slot', () => {
    const warn = jest.fn();
    const first = fakeManifest('feed', { entry: '/(tabs)/feed', tab: { slot: 'feed', component: fakeComponent('A') } });
    const second = fakeManifest('feed_two', { tab: { slot: 'feed', component: fakeComponent('B') } });
    const again = fakeManifest('feed', { title: 'Copy' });
    const registry = createRegistry([first, second, again], { strict: false, warn });
    expect(registry.modules).toEqual([first]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect((registry.tabComponent('feed') as { displayName?: string }).displayName).toBe('A');
  });

  it('warns on the real console when no warn function is given', () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      createRegistry([fakeManifest('bad', { entry: '/nope' })], { strict: false });
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('createRegistry default mode', () => {
  const holder = globalThis as { __DEV__?: boolean };
  const original = holder.__DEV__;
  afterEach(() => {
    holder.__DEV__ = original;
  });

  it('throws while __DEV__ is true', () => {
    holder.__DEV__ = true;
    expect(() => createRegistry([fakeManifest('bad', { entry: '/nope' })])).toThrow(ModuleRegistryError);
  });

  it('skips with a warning while __DEV__ is false', () => {
    holder.__DEV__ = false;
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const registry = createRegistry([fakeManifest('bad', { entry: '/nope' }), fakeManifest('ok')]);
      expect(registry.modules.map((m) => m.id)).toEqual(['ok']);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('visibleModules and visibleGroups', () => {
  const manifests = [
    fakeManifest('buggy', { group: 'everyday', order: 40, title: 'Buggy' }),
    fakeManifest('exit_pass', { group: 'everyday', order: 20, title: 'Exit passes' }),
    fakeManifest('gate_pass', { group: 'everyday', order: 20, title: 'Gate passes' }),
    fakeManifest('apple', { group: 'everyday', order: 20, title: 'apple orchard' }),
    fakeManifest('task', { group: 'operations', order: 60, title: 'Tasks' }),
    fakeManifest('employee', { group: 'people', order: 10, title: 'Employees' }),
    fakeManifest('settings', { group: 'admin', order: 1, title: 'Settings' }),
  ];
  const all = createCaps(manifests.map((m) => m.menuCap));

  it('lists the modules whose menu key is granted, grouped in the fixed group order', () => {
    const registry = strict([...manifests].reverse());
    expect(registry.visibleModules(all).map((m) => m.id)).toEqual([
      'apple',
      'exit_pass',
      'gate_pass',
      'buggy',
      'task',
      'employee',
      'settings',
    ]);
    expect(GROUP_ORDER).toEqual(['everyday', 'operations', 'people', 'admin']);
  });

  it('sorts by order, then by title without regard to case', () => {
    const registry = strict(manifests);
    const everyday = registry.visibleModules(all).filter((m) => m.group === 'everyday');
    expect(everyday.map((m) => m.title)).toEqual(['apple orchard', 'Exit passes', 'Gate passes', 'Buggy']);
  });

  it('hides a module whose menu key is missing, even when its other keys are granted', () => {
    const registry = strict(manifests);
    const caps = createCaps(['exit_pass.access', 'exit_pass.create', 'task.menu']);
    expect(registry.visibleModules(caps).map((m) => m.id)).toEqual(['task']);
  });

  it('takes a plain array, a Set or a Caps object, and nothing grants nothing', () => {
    const registry = strict(manifests);
    expect(registry.visibleModules(['task.menu']).map((m) => m.id)).toEqual(['task']);
    expect(registry.visibleModules(new Set(['task.menu'])).map((m) => m.id)).toEqual(['task']);
    expect(registry.visibleModules(createCaps(['task.menu'])).map((m) => m.id)).toEqual(['task']);
    expect(registry.visibleModules([])).toEqual([]);
    expect(registry.visibleModules(null)).toEqual([]);
    expect(registry.visibleModules(undefined)).toEqual([]);
  });

  it('returns a new array each time', () => {
    const registry = strict(manifests);
    const first = registry.visibleModules(all);
    first.pop();
    expect(registry.visibleModules(all)).toHaveLength(manifests.length);
  });

  it('visibleGroups returns only the groups that have a visible module, with their titles', () => {
    const registry = strict(manifests);
    const groups = registry.visibleGroups(createCaps(['task.menu', 'settings.menu', 'buggy.menu']));
    expect(groups.map((g) => [g.group, g.title, g.modules.map((m) => m.id)])).toEqual([
      ['everyday', 'Everyday', ['buggy']],
      ['operations', 'Operations', ['task']],
      ['admin', 'Admin', ['settings']],
    ]);
    expect(GROUP_TITLES.people).toBe('People');
    expect(registry.visibleGroups([])).toEqual([]);
  });
});

describe('tabComponent', () => {
  it('returns the component of the module that owns the slot, or undefined', () => {
    const home = fakeComponent('Home');
    const inbox = fakeComponent('Inbox');
    const registry = strict([
      fakeManifest('home', { entry: '/(tabs)/home', tab: { slot: 'home', component: home } }),
      fakeManifest('notification', { entry: '/(tabs)/inbox', tab: { slot: 'inbox', component: inbox } }),
      fakeManifest('exit_pass'),
    ]);
    expect(registry.tabComponent('home')).toBe(home);
    expect(registry.tabComponent('inbox')).toBe(inbox);
    expect(registry.tabComponent('feed')).toBeUndefined();
    expect(registry.tabComponent('me')).toBeUndefined();
  });
});

describe('inboxSections', () => {
  const section = (title: string, cap: Capability, count: (c: InboxCounts) => number) => ({
    title,
    cap,
    count,
    component: fakeComponent(title),
  });

  it('lists the sections whose capability is granted, in registry order, with the title, cap and component', () => {
    const component = fakeComponent('Exit');
    const registry = strict([
      fakeManifest('task', {
        group: 'operations',
        order: 60,
        inbox: section('Tasks', 'task.access', (c) => c.counts['task.open'] ?? 0),
      }),
      fakeManifest('exit_pass', {
        order: 20,
        inbox: { title: 'Exit passes', cap: 'exit_pass.approve', count: (c) => c.counts['exit_pass.pending'] ?? 0, component },
      }),
      fakeManifest('plain'),
    ]);
    const sections = registry.inboxSections(createCaps(['task.access', 'exit_pass.approve']));
    expect(sections.map((s) => [s.module, s.title, s.cap])).toEqual([
      ['exit_pass', 'Exit passes', 'exit_pass.approve'],
      ['task', 'Tasks', 'task.access'],
    ]);
    expect(sections[0].component).toBe(component);
    expect(sections[0].count(counts({ 'exit_pass.pending': 3 }))).toBe(3);
    expect(sections[1].count(counts({}))).toBe(0);

    expect(registry.inboxSections(createCaps(['task.access'])).map((s) => s.module)).toEqual(['task']);
    expect(registry.inboxSections([])).toEqual([]);
  });

  it('never lets a faulty count function break the caller', () => {
    const registry = strict([
      fakeManifest('a', { inbox: section('A', 'a.access', () => Number.NaN) }),
      fakeManifest('b', {
        order: 11,
        inbox: section('B', 'b.access', () => {
          throw new Error('boom');
        }),
      }),
      fakeManifest('c', { order: 12, inbox: section('C', 'c.access', () => -4) }),
      fakeManifest('d', { order: 13, inbox: section('D', 'd.access', () => 2.9) }),
      fakeManifest('e', { order: 14, inbox: section('E', 'e.access', () => Infinity) }),
    ]);
    const sections = registry.inboxSections(createCaps(['a.access', 'b.access', 'c.access', 'd.access', 'e.access']));
    expect(sections.map((s) => s.count(counts()))).toEqual([0, 0, 0, 2, 0]);
  });
});

describe('quickActions', () => {
  it('lists the quick actions whose capability is granted, in registry order', () => {
    const registry = strict([
      fakeManifest('gate_pass', { order: 30, quickAction: { key: 'new_gate_pass', cap: 'gate_pass.create', route: '/m/gate_pass/new' } }),
      fakeManifest('exit_pass', {
        order: 20,
        title: 'Exit pass',
        icon: 'exit',
        quickAction: { key: 'new_exit_pass', cap: 'exit_pass.create', route: '/m/exit_pass/new' },
      }),
      fakeManifest('task'),
    ]);
    expect(registry.quickActions(createCaps(['exit_pass.create', 'gate_pass.create']))).toEqual([
      {
        key: 'new_exit_pass',
        cap: 'exit_pass.create',
        route: '/m/exit_pass/new',
        module: 'exit_pass',
        title: 'Exit pass',
        icon: 'exit',
      },
      expect.objectContaining({ key: 'new_gate_pass', module: 'gate_pass' }),
    ]);
    expect(registry.quickActions(createCaps(['gate_pass.create'])).map((q) => q.key)).toEqual(['new_gate_pass']);
    expect(registry.quickActions(['exit_pass.access'])).toEqual([]);
  });
});

describe('resolveWebUrl', () => {
  const registry = strict([
    fakeManifest('exit_pass', {
      links: [
        { web: '/exitpass', app: () => '/m/exit_pass' },
        { web: '/exitpass/pending', app: () => '/m/exit_pass/pending' },
        { web: '/exitpass/:id', app: (p) => `/m/exit_pass/${p.id}` },
        { web: '/portal/exitpass/:id/edit', app: (p) => `/m/exit_pass/${p.id}/edit` },
      ],
    }),
    fakeManifest('task', {
      order: 60,
      links: [
        { web: '/tasks', app: (p) => (p.status ? `/m/task?status=${p.status}` : '/m/task') },
        { web: '/tasks/:id', app: (p) => `/m/task/${p.id}` },
      ],
    }),
    fakeManifest('home', { entry: '/(tabs)/home', tab: { slot: 'home', component: fakeComponent() }, links: [{ web: '/home', app: () => '/(tabs)/home' }] }),
  ]);

  it('maps a web path to an app route, filling :params', () => {
    expect(registry.resolveWebUrl('/exitpass')).toBe('/m/exit_pass');
    expect(registry.resolveWebUrl('/exitpass/42')).toBe('/m/exit_pass/42');
    expect(registry.resolveWebUrl('/portal/exitpass/7/edit')).toBe('/m/exit_pass/7/edit');
    expect(registry.resolveWebUrl('/home')).toBe('/(tabs)/home');
  });

  it('prefers a fixed path over a :param path, whatever the order of the links', () => {
    expect(registry.resolveWebUrl('/exitpass/pending')).toBe('/m/exit_pass/pending');
  });

  it('ignores a trailing slash, the fragment, double slashes and letter case', () => {
    expect(registry.resolveWebUrl('/exitpass/42/')).toBe('/m/exit_pass/42');
    expect(registry.resolveWebUrl('/exitpass/42#top')).toBe('/m/exit_pass/42');
    expect(registry.resolveWebUrl('//exitpass//42')).toBe('/m/exit_pass/42');
    expect(registry.resolveWebUrl('/ExitPass/42')).toBe('/m/exit_pass/42');
  });

  it('accepts a full portal URL and hands the query string to the link as parameters', () => {
    expect(registry.resolveWebUrl('https://portal.example.test/tasks/9?from=push')).toBe('/m/task/9');
    expect(registry.resolveWebUrl('/tasks?status=open')).toBe('/m/task?status=open');
    expect(registry.resolveWebUrl('/tasks?status=a%20b')).toBe('/m/task?status=a b');
  });

  it('path parameters win over query parameters and are decoded', () => {
    expect(registry.resolveWebUrl('/exitpass/a%20b?id=zzz')).toBe('/m/exit_pass/a b');
    // A broken escape stays as it is instead of throwing.
    expect(registry.resolveWebUrl('/exitpass/100%')).toBe('/m/exit_pass/100%');
  });

  it('refuses a path value that would add or climb segments or start a query or fragment in the app route', () => {
    expect(registry.resolveWebUrl('/exitpass/a%2Fb')).toBeNull();
    expect(registry.resolveWebUrl('/exitpass/..%2F..%2Fm%2Fsettings')).toBeNull();
    expect(registry.resolveWebUrl('/exitpass/..')).toBeNull();
    expect(registry.resolveWebUrl('/exitpass/.')).toBeNull();
    expect(registry.resolveWebUrl('/exitpass/a%5Cb')).toBeNull();
    expect(registry.resolveWebUrl('/exitpass/a%3Fb')).toBeNull();
    expect(registry.resolveWebUrl('/exitpass/a%23b')).toBeNull();
    // A value that only contains dots among other text is an ordinary value.
    expect(registry.resolveWebUrl('/exitpass/v1.2')).toBe('/m/exit_pass/v1.2');
  });

  it('keeps query parameters named like Object members', () => {
    const echo = strict([
      fakeManifest('echo', { links: [{ web: '/echo', app: (p) => `/m/echo?${Object.keys(p).sort().join(',')}` }] }),
    ]);
    expect(echo.resolveWebUrl('/echo?constructor=1&toString=2&hasOwnProperty=3&a=4')).toBe(
      '/m/echo?a,constructor,hasOwnProperty,toString',
    );
  });

  it('returns null for an unknown URL, other schemes, relative text, and non-text', () => {
    expect(registry.resolveWebUrl('/nothing/here')).toBeNull();
    expect(registry.resolveWebUrl('/exitpass/1/2/3')).toBeNull();
    expect(registry.resolveWebUrl('exitpass')).toBeNull();
    expect(registry.resolveWebUrl('mailto:someone@example.test')).toBeNull();
    expect(registry.resolveWebUrl('')).toBeNull();
    expect(registry.resolveWebUrl(undefined as unknown as string)).toBeNull();
  });

  it('skips a link whose app function throws or returns something that is not a route', () => {
    const warn = jest.fn();
    const faulty = createRegistry(
      [
        fakeManifest('a', {
          links: [
            {
              web: '/a/:id',
              app: () => {
                throw new Error('boom');
              },
            },
            { web: '/a/:id', app: () => 'not a route' },
            { web: '/a/:id', app: (p) => `/m/a/${p.id}` },
          ],
        }),
      ],
      { strict: true, warn },
    );
    expect(faulty.resolveWebUrl('/a/5')).toBe('/m/a/5');
  });

  it('returns null when only faulty links match', () => {
    const faulty = strict([fakeManifest('a', { links: [{ web: '/a', app: () => '' }] })]);
    expect(faulty.resolveWebUrl('/a')).toBeNull();
  });
});

describe('noticeKeys', () => {
  it('uses the default keys when the manifest has no onNotice', () => {
    const registry = strict([fakeManifest('exit_pass')]);
    expect(registry.noticeKeys(notice())).toEqual([
      ['exit_pass', 'list'],
      ['exit_pass', 'detail', 123],
      ['exit_pass', 'counts'],
    ]);
  });

  it('uses the manifest onNotice when there is one', () => {
    const onNotice = jest.fn((n: ChangeNotice) => [['feed', 'reactions'], ['home', 'summary', n.id]]);
    const registry = strict([fakeManifest('feed', { onNotice })]);
    const n = notice({ module: 'feed', entity: 'reaction', id: 'post-9' });
    expect(registry.noticeKeys(n)).toEqual([['feed', 'reactions'], ['home', 'summary', 'post-9']]);
    expect(onNotice).toHaveBeenCalledWith(n);
  });

  it('keeps an empty answer of onNotice (the module wants nothing refetched)', () => {
    const registry = strict([fakeManifest('feed', { onNotice: () => [] })]);
    expect(registry.noticeKeys(notice({ module: 'feed' }))).toEqual([]);
  });

  it('falls back to the default keys for a module with no manifest', () => {
    const registry = strict([fakeManifest('exit_pass')]);
    expect(registry.noticeKeys(notice({ module: 'me', id: null }))).toEqual([
      ['me', 'list'],
      ['me', 'detail'],
      ['me', 'counts'],
    ]);
  });

  it('a list-wide notice (id null) refreshes every detail of the module, not a detail with id null', () => {
    expect(defaultNoticeKeys(notice({ id: null }))).toEqual([
      ['exit_pass', 'list'],
      ['exit_pass', 'detail'],
      ['exit_pass', 'counts'],
    ]);
    expect(defaultNoticeKeys(notice({ id: 0 }))[1]).toEqual(['exit_pass', 'detail', 0]);
  });

  it('never throws: a faulty onNotice gives the default keys, a faulty answer is cleaned', () => {
    const warn = jest.fn();
    const throwing = createRegistry(
      [
        fakeManifest('a', {
          onNotice: () => {
            throw new Error('boom');
          },
        }),
        fakeManifest('b', { onNotice: (() => 'nope') as unknown as ModuleManifest['onNotice'] }),
        fakeManifest('c', { onNotice: (() => [['c', 'list'], [], 'x', null]) as unknown as ModuleManifest['onNotice'] }),
      ],
      { strict: true, warn },
    );
    expect(throwing.noticeKeys(notice({ module: 'a', id: 1 }))).toEqual(defaultNoticeKeys(notice({ module: 'a', id: 1 })));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(throwing.noticeKeys(notice({ module: 'b', id: 1 }))).toEqual(defaultNoticeKeys(notice({ module: 'b', id: 1 })));
    expect(throwing.noticeKeys(notice({ module: 'c' }))).toEqual([['c', 'list']]);
  });
});

describe('outboxHandler', () => {
  const approve = { onDone: jest.fn() };
  const registry = strict([fakeManifest('exit_pass', { outbox: { approve } }), fakeManifest('task')]);

  it('returns the handler of a kind', () => {
    expect(registry.outboxHandler('exit_pass', 'approve')).toBe(approve);
  });

  it('returns undefined for an unknown module or kind, and never reaches inherited properties', () => {
    expect(registry.outboxHandler('exit_pass', 'reject')).toBeUndefined();
    expect(registry.outboxHandler('task', 'approve')).toBeUndefined();
    expect(registry.outboxHandler('nope', 'approve')).toBeUndefined();
    expect(registry.outboxHandler('exit_pass', 'toString')).toBeUndefined();
    expect(registry.outboxHandler('exit_pass', '__proto__')).toBeUndefined();
  });
});

describe('noPersistModules', () => {
  it('lists the ids of the modules with persist false, and only those', () => {
    const registry = strict([
      fakeManifest('guest_id', { persist: false }),
      fakeManifest('attendance', { persist: false }),
      fakeManifest('exit_pass', { persist: true }),
      fakeManifest('task'),
    ]);
    expect(registry.noPersistModules()).toEqual(['attendance', 'guest_id']);
    expect(createRegistry([], { strict: true }).noPersistModules()).toEqual([]);
  });
});

describe('lookups', () => {
  it('get and has find an accepted module by id, and modules is in registry order and read only', () => {
    const a = fakeManifest('a', { order: 2 });
    const b = fakeManifest('b', { order: 1 });
    const registry = strict([a, b]);
    expect(registry.get('a')).toBe(a);
    expect(registry.get('zzz')).toBeUndefined();
    expect(registry.has('b')).toBe(true);
    expect(registry.has('toString')).toBe(false);
    expect(registry.modules).toEqual([b, a]);
    expect(Object.isFrozen(registry.modules)).toBe(true);
  });
});
