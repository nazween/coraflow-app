/**
 * The routes of the screens of this task (task C-APP-AUD-03) as strings. The list pages are the core's section pages
 * (`/m/audit/<page>`); this adds the three detail pages and reads a route parameter the safe way.
 */
import { sectionRoute } from '../core/routes';

import { toId } from '../schemas';

export const ACTIONS_ROUTE = sectionRoute('actions');
export const ISSUES_ROUTE = sectionRoute('issues');
export const INVESTIGATIONS_ROUTE = sectionRoute('investigations');

export function actionRoute(id: number | string): string {
  return `/m/audit/actions/${id}`;
}

export function issueRoute(id: number | string): string {
  return `/m/audit/issues/${id}`;
}

export function investigationRoute(id: number | string): string {
  return `/m/audit/investigations/${id}`;
}

/**
 * The id of a detail route (`[id]` of expo-router arrives as a string, or as an array of strings). Null when it is not a whole number
 * of at least 1, so a wrong link shows "We couldn't find this" instead of asking the server for nonsense.
 */
export function routeId(param: string | string[] | undefined): number | null {
  return toId(Array.isArray(param) ? param[0] : param);
}
