/**
 * The query keys of CoraAudit (plan section 9.4) and what a change notice makes stale. Every key starts with `audit`. The later audit
 * tasks use these keys and never declare their own roots.
 *
 *   ['audit', 'dashboard']                         the dashboard (dashboard_stats)
 *   ['audit', 'inspections', filters?]             a list of inspections (get_inspections), by its filters
 *   ['audit', 'inspection', id]                    one inspection with its sections, questions, answers and photos (get_inspection)
 *   ['audit', 'templates', filters?]               the templates (get_templates)
 *   ['audit', 'template', id]                      one template with its sections and questions (get_template)
 *   ['audit', 'actions', filters?]                 corrective actions (get_actions)
 *   ['audit', 'action', id]                        one action (get_action)
 *   ['audit', 'issues', filters?]  ['audit', 'issue', id]
 *   ['audit', 'investigations']    ['audit', 'investigation', id]
 *   ['audit', 'schedules']         ['audit', 'upcoming']   schedules, and the schedules due soon (get_upcoming_inspections)
 *   ['audit', 'assets', filters?]
 *   ['audit', 'training', kind]                    programs, sessions, attendance or certifications
 *   ['audit', 'analytics', name, params?]          one analytics read (summary, trends, performance, flagged, most_used)
 *   ['audit', 'settings', name]                    settings, system_settings, locations, portal_users, roles, email_templates, notifications
 *   ['audit', 'activity', filters?]                the activity log
 *   ['audit', 'users']  ['audit', 'employees']     the people pickers
 *   ['audit', 'search', q]                         a search
 */
import type { QueryKey } from '@tanstack/react-query';

import type { ChangeNotice } from '@/lib/modules';
import { canonicalId, keys, type ModuleQueryKey } from '@/lib/query';

const base = keys('audit');

/** A filters object without the entries that mean "no filter", so that "no filter" and "an empty one" are one list. */
function clean(filters: object | undefined): object | undefined {
  if (!filters) return undefined;
  const kept: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === '') continue;
    kept[name] = value;
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

function withFilters(root: string, filters?: object): ModuleQueryKey {
  const kept = clean(filters);
  return kept ? base.custom(root, kept) : base.custom(root);
}

export const auditKeys = {
  /** Every query of the module. */
  all: (): ModuleQueryKey => base.all(),
  dashboard: (): ModuleQueryKey => base.custom('dashboard'),
  inspections: (filters?: object): ModuleQueryKey => withFilters('inspections', filters),
  inspection: (id: number | string): ModuleQueryKey => base.custom('inspection', canonicalId(id)),
  templates: (filters?: object): ModuleQueryKey => withFilters('templates', filters),
  template: (id: number | string): ModuleQueryKey => base.custom('template', canonicalId(id)),
  actions: (filters?: object): ModuleQueryKey => withFilters('actions', filters),
  action: (id: number | string): ModuleQueryKey => base.custom('action', canonicalId(id)),
  issues: (filters?: object): ModuleQueryKey => withFilters('issues', filters),
  issue: (id: number | string): ModuleQueryKey => base.custom('issue', canonicalId(id)),
  investigations: (): ModuleQueryKey => base.custom('investigations'),
  investigation: (id: number | string): ModuleQueryKey => base.custom('investigation', canonicalId(id)),
  schedules: (): ModuleQueryKey => base.custom('schedules'),
  upcoming: (): ModuleQueryKey => base.custom('upcoming'),
  assets: (filters?: object): ModuleQueryKey => withFilters('assets', filters),
  training: (kind: string, params?: object): ModuleQueryKey => (clean(params) ? base.custom('training', kind, clean(params)) : base.custom('training', kind)),
  analytics: (name: string, params?: object): ModuleQueryKey => (clean(params) ? base.custom('analytics', name, clean(params)) : base.custom('analytics', name)),
  settings: (name?: string): ModuleQueryKey => (name === undefined ? base.custom('settings') : base.custom('settings', name)),
  /** The locations are part of the website's settings family, so a settings notice reaches them. */
  locations: (): ModuleQueryKey => base.custom('settings', 'locations'),
  activity: (filters?: object): ModuleQueryKey => withFilters('activity', filters),
  users: (): ModuleQueryKey => base.custom('users'),
  employees: (): ModuleQueryKey => base.custom('employees'),
  search: (q: string): ModuleQueryKey => base.custom('search', q),
};

/** Roots (the first two parts) of the list families, to invalidate a whole family at once. */
const root = (name: string): ModuleQueryKey => base.custom(name);

const HOME_SUMMARY: QueryKey = keys('home').custom('summary');

/** A key for one record when the notice names it, else the whole family (a list-wide notice has `id` null). */
function one(name: string, id: ChangeNotice['id']): ModuleQueryKey {
  return id === null || id === undefined ? root(name) : base.custom(name, canonicalId(id));
}

/**
 * The query keys a change notice of the `audit` module makes stale. The gateway's entities are `inspection`, `template`, `action`,
 * `issue`, `investigation`, `schedule`, `asset`, `training` and `settings` (wave-C.md section 5); `id` is the record's, or null when the
 * whole list changed. A notice with another entity makes the whole module stale.
 *
 * An inspection also moves Home's summary (the Admin Home's "audits" card counts the inspections in progress). Nothing here moves the
 * Inbox counts: an audit action that is given to a person arrives as a task notice of the Tasks module.
 *
 * Only the queries on screen are fetched again at once (the registry's rule); the others are marked stale.
 */
export function auditNoticeKeys(notice: ChangeNotice): QueryKey[] {
  const { entity, id } = notice;
  switch (entity) {
    case 'inspection':
      return [
        auditKeys.dashboard(),
        root('inspections'),
        one('inspection', id),
        root('analytics'),
        root('activity'),
        root('search'),
        HOME_SUMMARY,
      ];
    case 'template':
      return [
        root('templates'),
        one('template', id),
        auditKeys.dashboard(),
        root('analytics'),
        root('search'),
        auditKeys.schedules(),
        auditKeys.upcoming(),
        root('activity'),
      ];
    case 'action':
      // An inspection's own answer carries its linked actions, so every cached inspection goes stale too.
      return [
        root('actions'),
        one('action', id),
        auditKeys.dashboard(),
        root('inspection'),
        root('analytics'),
        root('search'),
        root('activity'),
      ];
    case 'issue':
      return [root('issues'), one('issue', id), root('analytics'), root('activity')];
    case 'investigation':
      return [auditKeys.investigations(), one('investigation', id), root('activity')];
    case 'schedule':
      return [auditKeys.schedules(), auditKeys.upcoming()];
    case 'asset':
      return [root('assets')];
    case 'training':
      // A training notice carries a program or a session id: the app never matches it to one record.
      return [root('training')];
    case 'settings':
      // A settings notice carries a location or an e-mail template id, or none: the whole settings family goes stale.
      return [root('settings'), root('activity')];
    default:
      return [auditKeys.all()];
  }
}
