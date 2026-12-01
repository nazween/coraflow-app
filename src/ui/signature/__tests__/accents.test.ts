/**
 * Who wears which brand accent (X-APP-10). The module-by-module completeness check, against the installed manifests, is in
 * src/features/shell/__tests__/moduleAccents.test.ts; this file holds the lookup rules and the meaning of each hue.
 */
import { isIconName } from '@/ui/Icon';
import { ACCENT_NAMES } from '@/ui/theme/color';

import { ACCENT_MEMBERS, DEFAULT_ACCENT, GROUP_ACCENTS, accentForIcon, accentForModule, resolveAccent } from '../accents';

describe('the accent lists', () => {
  it('give every hue a meaning, some modules and some icons', () => {
    expect(Object.keys(ACCENT_MEMBERS).sort()).toEqual([...ACCENT_NAMES].sort());
    for (const name of ACCENT_NAMES) {
      expect(ACCENT_MEMBERS[name].meaning.length).toBeGreaterThan(0);
      expect(ACCENT_MEMBERS[name].modules.length).toBeGreaterThan(0);
      expect(ACCENT_MEMBERS[name].icons.length).toBeGreaterThan(0);
    }
  });

  it('list a module or an icon under one hue only', () => {
    const modules = ACCENT_NAMES.flatMap((name) => ACCENT_MEMBERS[name].modules);
    const icons = ACCENT_NAMES.flatMap((name) => ACCENT_MEMBERS[name].icons);
    expect(new Set(modules).size).toBe(modules.length);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('only name icons the icon set has', () => {
    for (const name of ACCENT_NAMES) for (const icon of ACCENT_MEMBERS[name].icons) expect([icon, isIconName(icon)]).toEqual([icon, true]);
  });

  it('keep the grouping by meaning: passes and safety teal, money gold, people and HR coral, trips, events and activities sky', () => {
    for (const id of ['exit_pass', 'gate_pass', 'guest_id', 'fsms', 'wifi']) expect([id, accentForModule(id)]).toEqual([id, 'teal']);
    for (const id of ['city_ledger', 'service_charge']) expect([id, accentForModule(id)]).toEqual([id, 'gold']);
    for (const id of ['employee', 'department', 'career', 'attendance', 'profile']) expect([id, accentForModule(id)]).toEqual([id, 'coral']);
    for (const id of ['trip', 'event', 'activity', 'calendar']) expect([id, accentForModule(id)]).toEqual([id, 'sky']);
  });

  it('are not a rainbow: no hue holds more than a third of the apps, and the money hue is the smallest', () => {
    const sizes = ACCENT_NAMES.map((name) => ACCENT_MEMBERS[name].modules.length);
    const total = sizes.reduce((sum, size) => sum + size, 0);
    for (const size of sizes) expect(size / total).toBeLessThanOrEqual(1 / 3);
    expect(ACCENT_MEMBERS.gold.modules.length).toBe(Math.min(...sizes));
  });
});

describe('the lookups', () => {
  it('find a module and an icon, and say nothing for what is not listed', () => {
    expect(accentForModule('exit_pass')).toBe('teal');
    expect(accentForModule('no_such_module')).toBeUndefined();
    expect(accentForModule('toString')).toBeUndefined();
    expect(accentForIcon('coins')).toBe('gold');
    expect(accentForIcon('wave')).toBeUndefined();
    expect(accentForIcon('constructor')).toBeUndefined();
  });

  it('resolve an app by its module first, then its icon, then its launcher group, then the lagoon accent', () => {
    // The module wins over the icon and the group.
    expect(resolveAccent({ module: 'city_ledger', icon: 'exit', group: 'admin' })).toBe('gold');
    // An unlisted module falls to its icon.
    expect(resolveAccent({ module: 'new_thing', icon: 'trophy', group: 'admin' })).toBe('pink');
    // An unlisted icon falls to the group.
    expect(resolveAccent({ module: 'new_thing', icon: 'wave', group: 'people' })).toBe('coral');
    expect(resolveAccent({ module: 'new_thing', icon: 'not-an-icon', group: 'everyday' })).toBe(GROUP_ACCENTS.everyday);
    // Nothing known at all.
    expect(resolveAccent({ module: 'new_thing', icon: 'wave', group: 'elsewhere' })).toBe(DEFAULT_ACCENT);
    expect(resolveAccent({})).toBe(DEFAULT_ACCENT);
    // A group named like an Object.prototype member is not a group.
    expect(resolveAccent({ group: 'constructor' })).toBe(DEFAULT_ACCENT);
    expect(resolveAccent({ group: 'toString' })).toBe(DEFAULT_ACCENT);
  });

  it('give every launcher group a hue', () => {
    for (const group of ['everyday', 'operations', 'people', 'admin']) expect(ACCENT_NAMES).toContain(GROUP_ACCENTS[group]);
  });
});

describe('the Home quick actions', () => {
  // The server's quick-action catalogue and the Home shortcuts (portal QuickActionCatalogue and HomeSummary): [icon, module].
  // A Home tile only knows its icon, so the icon must lead to the same hue as the app it opens.
  const HOME_TILES: readonly (readonly [string, string])[] = [
    ['wifi', 'wifi'],
    ['starbubble', 'ta_mentions'],
    ['bed', 'my_room'],
    ['menu', 'freedom_menu'],
    ['coins', 'service_charge'],
    ['book', 'city_ledger'],
    ['exit', 'exit_pass'],
    ['clip', 'exit_pass'],
    ['clock', 'exit_pass'],
    ['boat', 'trip'],
    ['ticket', 'event'],
    ['sparkle', 'activity'],
    ['trophy', 'league'],
    ['buggy', 'buggy'],
    ['tasks', 'task'],
    ['people', 'employee'],
    ['shield', 'exit_pass'],
    ['plane', 'exit_pass'],
  ];

  it.each(HOME_TILES)('shows the %s icon of the %s app in the hue of that app', (icon, module) => {
    expect(accentForModule(module)).toBeDefined();
    expect(accentForIcon(icon)).toBe(accentForModule(module));
  });
});
