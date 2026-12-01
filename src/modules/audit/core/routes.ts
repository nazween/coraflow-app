/**
 * The routes of CoraAudit as strings, and how a web address of the audit site becomes one of them (task C-APP-AUD-01).
 *
 * This task owns four route files (`index`, `_layout`, `inspections`, `search`); every other screen belongs to another task and is
 * linked by its path, so nothing here imports a screen of another task.
 */
import { toId, type SearchKind } from '../schemas';

export const AUDIT_HOME = '/m/audit';
export const INSPECTIONS_ROUTE = '/m/audit/inspections';
export const SEARCH_ROUTE = '/m/audit/search';
export const TEMPLATES_ROUTE = '/m/audit/templates';
export const ACTIONS_ROUTE = '/m/audit/actions';
export const SCHEDULES_ROUTE = '/m/audit/schedules';
export const ACTIVITY_LOG_ROUTE = '/m/audit/activity_log';

/** The runner: opens an inspection that is in progress. Presented full screen. */
export function runRoute(inspectionId: number | string): string {
  return `/m/audit/run/${inspectionId}`;
}

/** The report of an inspection that is completed. */
export function reportRoute(inspectionId: number | string): string {
  return `/m/audit/report/${inspectionId}`;
}

/** Where an inspection opens: the runner while it is in progress, the report once it is completed. */
export function inspectionRoute(inspection: { id: number; status: string }): string {
  return inspection.status === 'completed' ? reportRoute(inspection.id) : runRoute(inspection.id);
}

/** The section pages of the website, which the app has as `/m/audit/<page>` (the web path `/audit/<page>`). */
export const SECTION_PAGES = [
  'templates',
  'inspections',
  'actions',
  'issues',
  'investigations',
  'schedules',
  'analytics',
  'assets',
  'training',
  'activity_log',
  'settings',
] as const;
export type SectionPage = (typeof SECTION_PAGES)[number];

export function isSectionPage(value: unknown): value is SectionPage {
  return typeof value === 'string' && (SECTION_PAGES as readonly string[]).includes(value);
}

/** The route of a section page, with `/m/audit` for a name that is not one. */
export function sectionRoute(page: string): string {
  return isSectionPage(page) ? `/m/audit/${page}` : AUDIT_HOME;
}

/**
 * The route of a web address of the audit site (`/audit/run/12`, `/audit/report/12`, `/audit/template_builder?id=3`,
 * `/audit/actions?highlight=7`, a full address with a host, ...), or null when it is not one the app has. Parts the app does not read
 * (the host, a fragment) are ignored, and an id that is not a whole number never becomes a route.
 */
export function routeForWebUrl(url: string): string | null {
  let path = url.trim();
  const origin = /^[a-z][a-z0-9+.-]*:\/\/[^/]*/i.exec(path);
  if (origin) path = path.slice(origin[0].length);
  const hash = path.indexOf('#');
  if (hash >= 0) path = path.slice(0, hash);
  const questionMark = path.indexOf('?');
  const queryText = questionMark >= 0 ? path.slice(questionMark + 1) : '';
  if (questionMark >= 0) path = path.slice(0, questionMark);

  const query: Record<string, string> = {};
  for (const pair of queryText.split('&')) {
    if (pair === '') continue;
    const at = pair.indexOf('=');
    try {
      query[decodeURIComponent(at < 0 ? pair : pair.slice(0, at))] = at < 0 ? '' : decodeURIComponent(pair.slice(at + 1).replace(/\+/g, ' '));
    } catch {
      // A bad escape is skipped; the rest of the address still counts.
    }
  }

  const segments = path.split('/').filter((part) => part !== '');
  if (segments[0] !== 'audit') return null;
  const [, first, second] = segments;
  if (first === undefined) return AUDIT_HOME;

  if ((first === 'run' || first === 'report') && segments.length === 3) {
    const id = toId(second);
    return id === null ? null : first === 'run' ? runRoute(id) : reportRoute(id);
  }
  if (segments.length !== 2) return null;

  if (first === 'inspection_report') {
    const id = toId(query.id);
    return id === null ? INSPECTIONS_ROUTE : reportRoute(id);
  }
  if (first === 'template_builder') {
    const id = toId(query.id);
    return id === null ? TEMPLATES_ROUTE : `${TEMPLATES_ROUTE}/${id}`;
  }
  if (first === 'actions') {
    const id = toId(query.highlight);
    return id === null ? ACTIONS_ROUTE : `${ACTIONS_ROUTE}/${id}`;
  }
  return isSectionPage(first) ? sectionRoute(first) : null;
}

/** Where a search hit opens, from its website address; the kind's own list when the address is not one the app has. */
export function routeForSearchHit(hit: { type: SearchKind; url: string }): string {
  const route = routeForWebUrl(hit.url);
  if (route !== null) return route;
  return hit.type === 'inspection' ? INSPECTIONS_ROUTE : hit.type === 'action' ? ACTIONS_ROUTE : TEMPLATES_ROUTE;
}
