import { canonicalId, keys, type DetailId, type ModuleQueryKey } from '@/lib/query';

/**
 * The query keys of the Permissions screens. Every key starts with `['settings', 'permissions', ...]` (plan section 9.4), so
 * the Settings manifest's notice handler (`['settings']`) refreshes them with the rest of the module.
 *
 *   ['settings','permissions','catalog']                  GET /admin/permissions (the 18 flags, departments, roles)
 *   ['settings','permissions','stats']                    GET /admin/permissions/stats
 *   ['settings','permissions','list', filters]            GET /admin/permissions/users (page by page)
 *   ['settings','permissions','user', id]                 GET /admin/permissions/users/{id} (the person screen)
 *   ['settings','permissions','log', id]                  GET /admin/permissions/users/{id}/log
 *   ['settings','permissions','templates']                GET /admin/permissions/templates
 *   ['settings','permissions','filter-preview', type, value]   POST by-filter/preview (a count, asked again each time)
 *   ['settings','permissions','template-preview', id, ids]     POST templates/apply/preview
 *
 * None of them is written to disk: they hold names and what each person may do (every query sets `meta.persist: false`).
 */
const settings = keys('settings');

/** `42` and `'42'` are one person: a route param and a row's `id` must find the same cache entry. */
export const personId = (id: DetailId): DetailId => canonicalId(id);

export const permissionsKeys = {
  all: (): ModuleQueryKey => settings.custom('permissions'),
  catalog: (): ModuleQueryKey => settings.custom('permissions', 'catalog'),
  stats: (): ModuleQueryKey => settings.custom('permissions', 'stats'),
  lists: (): ModuleQueryKey => settings.custom('permissions', 'list'),
  list: (filters: object): ModuleQueryKey => settings.custom('permissions', 'list', filters),
  users: (): ModuleQueryKey => settings.custom('permissions', 'user'),
  user: (id: DetailId): ModuleQueryKey => settings.custom('permissions', 'user', personId(id)),
  logs: (): ModuleQueryKey => settings.custom('permissions', 'log'),
  log: (id: DetailId): ModuleQueryKey => settings.custom('permissions', 'log', personId(id)),
  templates: (): ModuleQueryKey => settings.custom('permissions', 'templates'),
  filterPreview: (type: string, value: string): ModuleQueryKey => settings.custom('permissions', 'filter-preview', type, value),
  templatePreview: (templateId: number, ids: readonly number[]): ModuleQueryKey =>
    settings.custom('permissions', 'template-preview', templateId, ids.join(',')),
};

/**
 * What a write makes stale: the people list (every page that is loaded), the stats, each cached person and each cached
 * history. The catalog and the templates did not change. Only mounted queries refetch (`invalidateForNotice`).
 */
export function afterWriteKeys(): ModuleQueryKey[] {
  return [permissionsKeys.lists(), permissionsKeys.stats(), permissionsKeys.users(), permissionsKeys.logs()];
}
