import { permissionsKeys, afterWriteKeys } from '../keys';
import {
  MAX_BULK_PEOPLE,
  NO_FILTERS,
  buildPermissions,
  changeQuestion,
  changeText,
  cleanIds,
  describePermissions,
  flagsOn,
  hasFilters,
  parseCatalog,
  parseHistory,
  parsePeople,
  parsePerson,
  parseStats,
  parseTemplates,
  peopleQuery,
  roleLabel,
  sourceLabel,
  topFlags,
  workLine,
} from '../schemas';
import { CATALOG_BODY, FLAGS, flagsOf, item, noFlags, person, template } from '../testing/fixtures';

describe('parsePerson and parsePeople', () => {
  it('reads one person of the server, with the 18 flags as booleans and both roles', () => {
    const parsed = parsePerson(item(person(1, { flags: flagsOf(['can_post_feed']), audit_role: 'viewer', housekeeping_role: 'minibar' })));
    expect(parsed).toMatchObject({ id: 601, staff_id: 'TP9001', name: 'Test Person 01', audit_role: 'viewer', housekeeping_role: 'minibar' });
    expect(Object.keys(parsed.flags)).toHaveLength(18);
    expect(parsed.flags.can_post_feed).toBe(true);
    expect(flagsOn(parsed)).toBe(1);
  });

  it('turns a text number into a number and a flag that is not a boolean into false', () => {
    const parsed = parsePerson({ id: '42', name: 'Test Person', flags: { can_post_feed: 'yes', gatepass_approval: true } });
    expect(parsed.id).toBe(42);
    expect(parsed.flags).toEqual({ can_post_feed: false, gatepass_approval: true });
    expect(parsed.department).toBeNull();
  });

  it('throws for an answer with no usable id, and drops the unreadable entries of a page', () => {
    expect(() => parsePerson({ name: 'No id' })).toThrow();
    const page = parsePeople([item(person(1)), { name: 'broken' }, null, item(person(2))]);
    expect(page.map((p) => p.id)).toEqual([601, 602]);
    expect(parsePeople('nope')).toEqual([]);
  });
});

describe('the other readers', () => {
  it('reads the catalog with its 18 flags and the pick lists, and drops a flag without a key', () => {
    const catalog = parseCatalog({ ...CATALOG_BODY, flags: [...FLAGS, { label: 'No key' }] });
    expect(catalog.flags).toHaveLength(18);
    expect(catalog.departments).toEqual(['Test Kitchen', 'Test Rooms']);
    expect(catalog.audit_roles).toEqual(['admin', 'manager', 'inspector', 'viewer']);
    expect(catalog.housekeeping_roles).toEqual(['attendant', 'minibar', 'admin']);
  });

  it('reads stats, templates and the history', () => {
    expect(parseStats({ total: 5, by_flag: { can_post_feed: 3 } })).toEqual({ total: 5, by_flag: { can_post_feed: 3 } });
    expect(parseStats(null)).toEqual({ total: 0, by_flag: {} });
    expect(parseTemplates([template(1, 'Front desk', ['can_post_feed']), { oops: true }])).toHaveLength(1);
    const [entry] = parseHistory([
      {
        id: 90,
        changed_by: { id: 7, name: 'Test Admin' },
        permission: 'can_post_feed',
        permission_label: 'Feed posting',
        old_value: false,
        new_value: true,
        source: 'bulk',
        source_detail: null,
        created_at: '2026-11-20T09:30:00+05:00',
      },
    ]);
    expect(entry).toMatchObject({ id: 90, permission_label: 'Feed posting', old_value: false, new_value: true, source: 'bulk' });
  });
});

describe('what a screen sends', () => {
  it('names the filters as the web form does and leaves an empty one out', () => {
    expect(peopleQuery(NO_FILTERS, 1)).toEqual({ department: undefined, role: undefined, search: undefined, has_permission: undefined, page: 1 });
    expect(peopleQuery({ search: '  Test  ', department: 'Test Kitchen', role: 'HOD', hasPermission: 'can_post_feed' }, 3)).toEqual({
      department: 'Test Kitchen',
      role: 'HOD',
      search: 'Test',
      has_permission: 'can_post_feed',
      page: 3,
    });
    expect(peopleQuery({ ...NO_FILTERS, search: 'x'.repeat(150) }, 1).search).toHaveLength(100);
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, role: 'HOD' })).toBe(true);
  });

  it('builds the permissions of a write as real booleans, only for the picked flags', () => {
    const body = buildPermissions({ can_post_feed: 'on', gatepass_approval: 'off', executive_office: undefined });
    expect(body).toEqual({ can_post_feed: true, gatepass_approval: false });
    expect(typeof body.gatepass_approval).toBe('boolean');
    expect(buildPermissions({ can_post_feed: 'on', not_a_flag: 'on' }, ['can_post_feed'])).toEqual({ can_post_feed: true });
  });

  it('cleans the ids of a selection: whole numbers of 1 or more, once each, in order', () => {
    expect(cleanIds([5, 3, 3, 0, -2, 1.5, 4])).toEqual([3, 4, 5]);
    expect(MAX_BULK_PEOPLE).toBe(200);
  });
});

describe('words', () => {
  it('says the role and department of a person, whichever there is', () => {
    expect(workLine({ role: 'Employee', department: 'Test Kitchen' })).toBe('Employee · Test Kitchen');
    expect(workLine({ role: 'HOD', department: null })).toBe('HOD');
    expect(workLine({ role: null, department: ' ' })).toBe('');
  });

  it('writes a role in sentence case, and "None" for no role', () => {
    expect(roleLabel('viewer')).toBe('Viewer');
    expect(roleLabel('front_desk')).toBe('Front desk');
    expect(roleLabel(null)).toBe('None');
    expect(roleLabel('')).toBe('None');
  });

  it('lists the three most-granted flags, most first, never a flag nobody holds or an unknown key', () => {
    const stats = { total: 9, by_flag: { can_post_feed: 4, gatepass_approval: 7, executive_office: 4, city_ledger_admin: 1, guestid_access: 0, mystery_key: 99 } };
    expect(topFlags(stats, FLAGS)).toEqual([
      { key: 'gatepass_approval', label: 'Gate pass approval', count: 7 },
      { key: 'executive_office', label: 'Executive Office', count: 4 },
      { key: 'can_post_feed', label: 'Feed posting', count: 4 },
    ]);
    expect(topFlags(undefined, FLAGS)).toEqual([]);
    expect(topFlags({ by_flag: noFlagsCount() }, FLAGS)).toEqual([]);
  });

  it('describes a change in a sentence and asks the question with the count', () => {
    expect(describePermissions({ can_post_feed: true, gatepass_approval: true, executive_office: false }, FLAGS)).toBe(
      'Turn on Feed posting and Gate pass approval. Turn off Executive Office.',
    );
    expect(describePermissions({}, FLAGS)).toBe('');
    expect(changeQuestion(12)).toBe('Change 12 people?');
    expect(changeQuestion(1)).toBe('Change 1 person?');
  });

  it('maps the history: the change, and where it came from', () => {
    const base = { permission: 'can_post_feed', old_value: false, new_value: true, source: 'single', source_detail: null };
    expect(changeText(base)).toBe('Off → On');
    expect(changeText({ ...base, old_value: true, new_value: false })).toBe('On → Off');
    expect(changeText({ permission: 'audit_role', old_value: false, new_value: true, source_detail: 'none → viewer' })).toBe('None → Viewer');
    expect(changeText({ permission: 'housekeeping_role', old_value: true, new_value: false, source_detail: 'minibar → none' })).toBe('Minibar → None');
    expect(sourceLabel({ source: 'single', source_detail: null })).toBe('One person');
    expect(sourceLabel({ source: 'bulk', source_detail: null })).toBe('Several people');
    expect(sourceLabel({ source: 'filter', source_detail: 'department: Test Kitchen' })).toBe('By filter · department: Test Kitchen');
    expect(sourceLabel({ source: 'template', source_detail: 'Front desk' })).toBe('Template · Front desk');
    expect(sourceLabel({ source: 'single', source_detail: 'none → viewer' })).toBe('One person');
  });
});

function noFlagsCount(): Record<string, number> {
  return Object.fromEntries(Object.keys(noFlags()).map((key) => [key, 0]));
}

describe('query keys', () => {
  it('all start with settings, permissions, and the person has its own key', () => {
    for (const key of [
      permissionsKeys.catalog(),
      permissionsKeys.stats(),
      permissionsKeys.list(NO_FILTERS),
      permissionsKeys.user(5),
      permissionsKeys.log(5),
      permissionsKeys.templates(),
      permissionsKeys.filterPreview('department', 'Test Kitchen'),
      permissionsKeys.templatePreview(1, [1, 2]),
    ]) {
      expect(key.slice(0, 2)).toEqual(['settings', 'permissions']);
    }
    expect(permissionsKeys.user(41)).toEqual(['settings', 'permissions', 'user', 41]);
  });

  it('gives a route param and a row id the same person key', () => {
    expect(permissionsKeys.user('41')).toEqual(permissionsKeys.user(41));
    expect(permissionsKeys.user('41')).toEqual(['settings', 'permissions', 'user', 41]);
  });

  it('names what a write makes stale: the list, the stats, the people and the histories', () => {
    expect(afterWriteKeys()).toEqual([
      ['settings', 'permissions', 'list'],
      ['settings', 'permissions', 'stats'],
      ['settings', 'permissions', 'user'],
      ['settings', 'permissions', 'log'],
    ]);
  });
});
