import { createRegistry } from '@/lib/modules';

import { auditKeys, auditNoticeKeys } from '../keys';
import manifest from '../module';
import { AUDIT_OUTBOX_KINDS } from '../outbox';
import { routeForSearchHit, routeForWebUrl, inspectionRoute } from '../core/routes';
import { AUDIT_SECTIONS, visibleSections } from '../core/menu';

const registry = createRegistry([manifest], { strict: true });

const notice = (entity: string, id: number | null = 12, action = 'updated') => ({ module: 'audit', entity, id, action, version: 5 });

describe('the audit manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'audit',
      title: 'CoraAudit',
      group: 'operations',
      entry: '/m/audit',
      menuCap: 'audit.menu',
      persist: true,
    });
    expect(manifest.keywords).toEqual(expect.arrayContaining(['inspection', 'audit']));
    expect(registry.issues).toEqual([]);
  });

  it('declares no quick action and no tab: Home draws the "audits" card from the server', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
  });

  it('is a launcher tile for a person who holds audit.menu, and only for them', () => {
    expect(registry.visibleModules(['audit.access', 'audit.menu']).map((module) => module.id)).toEqual(['audit']);
    expect(registry.visibleModules(['audit.access'])).toEqual([]);
    expect(registry.visibleModules([])).toEqual([]);
  });

  it('persists to disk, because offline work is the point of the runner', () => {
    expect(registry.noPersistModules()).not.toContain('audit');
  });

  it('has a handler for each of the three offline writes, and no others', () => {
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual(['answers.save', 'inspection.complete', 'photo.upload']);
    expect([...AUDIT_OUTBOX_KINDS].sort()).toEqual(['answers.save', 'inspection.complete', 'photo.upload']);
    for (const kind of AUDIT_OUTBOX_KINDS) {
      expect(registry.outboxHandler('audit', kind)).toBeDefined();
      expect(typeof registry.outboxHandler('audit', kind)?.onRejected).toBe('function');
    }
    expect(registry.outboxHandler('audit', 'inspection.delete')).toBeUndefined();
  });
});

describe('the web links', () => {
  it('maps the audit pages of the website to the screens', () => {
    expect(registry.resolveWebUrl('/audit')).toBe('/m/audit');
    expect(registry.resolveWebUrl('/audit/run/12')).toBe('/m/audit/run/12');
    expect(registry.resolveWebUrl('/audit/report/12')).toBe('/m/audit/report/12');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/audit/report/12')).toBe('/m/audit/report/12');
    for (const page of ['templates', 'inspections', 'issues', 'investigations', 'schedules', 'analytics', 'assets', 'training', 'activity_log', 'settings']) {
      expect(registry.resolveWebUrl(`/audit/${page}`)).toBe(`/m/audit/${page}`);
    }
    expect(registry.resolveWebUrl('/audit/inspection_report?id=7')).toBe('/m/audit/report/7');
    expect(registry.resolveWebUrl('/audit/inspection_report')).toBe('/m/audit/inspections');
    expect(registry.resolveWebUrl('/audit/template_builder?id=3')).toBe('/m/audit/templates/3');
    expect(registry.resolveWebUrl('/audit/template_builder')).toBe('/m/audit/templates');
    expect(registry.resolveWebUrl('/audit/actions?highlight=7')).toBe('/m/audit/actions/7');
    expect(registry.resolveWebUrl('/audit/actions')).toBe('/m/audit/actions');
  });

  it('never makes a route out of an id that is not a whole number, or a page the app does not have', () => {
    expect(registry.resolveWebUrl('/audit/run/abc')).toBe('/m/audit');
    expect(registry.resolveWebUrl('/audit/report/0')).toBe('/m/audit');
    expect(registry.resolveWebUrl('/audit/run/1.5')).toBe('/m/audit');
    expect(registry.resolveWebUrl('/audit/actions?highlight=../x')).toBe('/m/audit/actions');
    expect(registry.resolveWebUrl('/audit/profile')).toBe('/m/audit');
    expect(registry.resolveWebUrl('/audit/email_settings')).toBe('/m/audit');
  });

  it('agrees with the helper the search results use', () => {
    for (const url of ['/audit', '/audit/run/12', '/audit/report/9', '/audit/templates', '/audit/inspection_report?id=7', '/audit/template_builder?id=3', '/audit/actions?highlight=7']) {
      expect(routeForWebUrl(url)).toBe(registry.resolveWebUrl(url));
    }
    expect(routeForWebUrl('/feed')).toBeNull();
    expect(routeForWebUrl('/audit/run/1/extra')).toBeNull();
    expect(routeForWebUrl('/audit/profile')).toBeNull();
  });

  it('opens a search hit on its own screen, and on the kind\'s list when the address is not one the app has', () => {
    expect(routeForSearchHit({ type: 'inspection', url: 'https://portal.example.test/audit/run/12' })).toBe('/m/audit/run/12');
    expect(routeForSearchHit({ type: 'inspection', url: 'https://portal.example.test/audit/report/12' })).toBe('/m/audit/report/12');
    expect(routeForSearchHit({ type: 'template', url: 'https://portal.example.test/audit/template_builder?id=3' })).toBe('/m/audit/templates/3');
    expect(routeForSearchHit({ type: 'action', url: 'https://portal.example.test/audit/actions?highlight=7' })).toBe('/m/audit/actions/7');
    expect(routeForSearchHit({ type: 'action', url: 'https://elsewhere.test/x' })).toBe('/m/audit/actions');
    expect(routeForSearchHit({ type: 'template', url: '' })).toBe('/m/audit/templates');
    expect(routeForSearchHit({ type: 'inspection', url: 'nonsense' })).toBe('/m/audit/inspections');
  });

  it('opens an inspection in progress in the runner and a completed one in the report', () => {
    expect(inspectionRoute({ id: 5, status: 'in_progress' })).toBe('/m/audit/run/5');
    expect(inspectionRoute({ id: 5, status: 'completed' })).toBe('/m/audit/report/5');
  });
});

describe('what a change notice makes stale', () => {
  it('makes every key start with the module id', () => {
    for (const entity of ['inspection', 'template', 'action', 'issue', 'investigation', 'schedule', 'asset', 'training', 'settings', 'unheard-of']) {
      for (const key of auditNoticeKeys(notice(entity))) expect(['audit', 'home']).toContain(key[0]);
    }
    const declared = [
      auditKeys.all(),
      auditKeys.dashboard(),
      auditKeys.inspections(),
      auditKeys.inspection(1),
      auditKeys.templates(),
      auditKeys.template(1),
      auditKeys.actions(),
      auditKeys.action(1),
      auditKeys.issues(),
      auditKeys.issue(1),
      auditKeys.investigations(),
      auditKeys.investigation(1),
      auditKeys.schedules(),
      auditKeys.upcoming(),
      auditKeys.assets(),
      auditKeys.training('programs'),
      auditKeys.analytics('summary'),
      auditKeys.settings(),
      auditKeys.locations(),
      auditKeys.activity(),
      auditKeys.users(),
      auditKeys.employees(),
      auditKeys.search('x'),
    ];
    for (const key of declared) expect(key[0]).toBe('audit');
    expect(auditKeys.inspections({ status: 'completed' })[0]).toBe('audit');
    expect(auditKeys.inspection(12)).toEqual(['audit', 'inspection', 12]);
    expect(auditKeys.inspection('12')).toEqual(['audit', 'inspection', 12]);
    expect(auditKeys.search('mop')).toEqual(['audit', 'search', 'mop']);
    expect(auditKeys.training('sessions')).toEqual(['audit', 'training', 'sessions']);
    expect(auditKeys.analytics('summary', { days: 30 })).toEqual(['audit', 'analytics', 'summary', { days: 30 }]);
    expect(auditKeys.settings('system')).toEqual(['audit', 'settings', 'system']);
    expect(auditKeys.locations()).toEqual(['audit', 'settings', 'locations']);
  });

  it('gives "no filter" and "an empty filter" one key', () => {
    expect(auditKeys.inspections()).toEqual(['audit', 'inspections']);
    expect(auditKeys.inspections({})).toEqual(['audit', 'inspections']);
    expect(auditKeys.inspections({ status: undefined, template_name: '' })).toEqual(['audit', 'inspections']);
    expect(auditKeys.inspections({ status: 'completed' })).toEqual(['audit', 'inspections', { status: 'completed' }]);
  });

  it('answers an inspection notice with the dashboard, the lists, that inspection and Home\'s summary', () => {
    const keys = auditNoticeKeys(notice('inspection', 12, 'completed'));
    expect(keys).toEqual(expect.arrayContaining([['audit', 'dashboard'], ['audit', 'inspections'], ['audit', 'inspection', 12], ['home', 'summary']]));
    expect(registry.noticeKeys(notice('inspection', 12, 'completed'))).toEqual(keys);
  });

  it('makes every cached inspection stale for a notice with no id (the list changed)', () => {
    expect(auditNoticeKeys(notice('inspection', null))).toContainEqual(['audit', 'inspection']);
  });

  it('moves Home\'s summary for an inspection only', () => {
    for (const entity of ['template', 'action', 'issue', 'investigation', 'schedule', 'asset', 'training', 'settings']) {
      expect(auditNoticeKeys(notice(entity))).not.toContainEqual(['home', 'summary']);
    }
  });

  it('maps each entity to the query roots that show it', () => {
    expect(auditNoticeKeys(notice('template', 3))).toEqual(expect.arrayContaining([['audit', 'templates'], ['audit', 'template', 3], ['audit', 'dashboard']]));
    expect(auditNoticeKeys(notice('action', 4))).toEqual(expect.arrayContaining([['audit', 'actions'], ['audit', 'action', 4], ['audit', 'dashboard'], ['audit', 'inspection']]));
    expect(auditNoticeKeys(notice('issue', 5))).toEqual(expect.arrayContaining([['audit', 'issues'], ['audit', 'issue', 5]]));
    expect(auditNoticeKeys(notice('investigation', 6))).toEqual(expect.arrayContaining([['audit', 'investigations'], ['audit', 'investigation', 6]]));
    expect(auditNoticeKeys(notice('schedule', 7))).toEqual(expect.arrayContaining([['audit', 'schedules'], ['audit', 'upcoming']]));
    expect(auditNoticeKeys(notice('asset', 8))).toEqual([['audit', 'assets']]);
    expect(auditNoticeKeys(notice('training', 9))).toEqual([['audit', 'training']]);
    expect(auditNoticeKeys(notice('settings', null))).toEqual(expect.arrayContaining([['audit', 'settings']]));
  });

  it('never matches an id of the training or settings families to one record', () => {
    expect(auditNoticeKeys(notice('training', 42))).toEqual([['audit', 'training']]);
    expect(auditNoticeKeys(notice('settings', 42))).not.toContainEqual(['audit', 'settings', 42]);
  });

  it('makes the whole module stale for an entity it has not heard of', () => {
    expect(auditNoticeKeys(notice('something_new'))).toEqual([['audit']]);
  });
});

describe('the section menu', () => {
  const titles = (caps: string[]) => visibleSections((cap) => caps.includes(cap)).map((section) => section.title);

  it('lists the pages that are open to everybody who can open CoraAudit, for a viewer', () => {
    expect(titles(['audit.access'])).toEqual(['Inspections', 'Actions', 'Issues', 'Investigations', 'Schedules', 'Assets', 'Training']);
  });

  it('adds Templates only with audit.templates, Analytics with audit.analytics, Activity log with audit.activity_log and Settings with audit.settings', () => {
    expect(titles(['audit.templates'])).toContain('Templates');
    expect(titles(['audit.analytics'])).toContain('Analytics');
    expect(titles(['audit.activity_log'])).toContain('Activity log');
    expect(titles(['audit.settings'])).toContain('Settings');
    for (const [cap, title] of [['audit.templates', 'Templates'], ['audit.analytics', 'Analytics'], ['audit.activity_log', 'Activity log'], ['audit.settings', 'Settings']]) {
      expect(titles(['audit.access', 'audit.inspections'])).not.toContain(title);
      expect(titles(['audit.access', cap])).toContain(title);
    }
  });

  it('lists everything for a person who holds every capability, in the website\'s order', () => {
    const all = AUDIT_SECTIONS.map((section) => section.cap).filter((cap): cap is string => cap !== undefined);
    expect(titles(all)).toEqual(AUDIT_SECTIONS.map((section) => section.title));
    expect(titles(all)).toHaveLength(11);
  });

  it('points every row at a route under /m/audit', () => {
    for (const section of AUDIT_SECTIONS) expect(section.route).toBe(`/m/audit/${section.key}`);
  });

  it('lists nothing extra for the capability keys of the write permissions', () => {
    expect(titles(['audit.inspections', 'audit.actions', 'audit.issues'])).toEqual(['Inspections', 'Actions', 'Issues', 'Investigations', 'Schedules', 'Assets', 'Training']);
  });
});
