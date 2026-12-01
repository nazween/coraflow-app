/**
 * Routes for schedules, assets and training. The list pages are the core's section pages.
 */
import { sectionRoute } from '../core/routes';
import { toId } from '../schemas';

export const SCHEDULES_ROUTE = sectionRoute('schedules');
export const ASSETS_ROUTE = sectionRoute('assets');
export const TRAINING_ROUTE = sectionRoute('training');

export function sessionRoute(id: number | string): string {
  return `/m/audit/training/session/${id}`;
}

/** A route id, or null when the parameter is not a whole number of at least 1. */
export function routeId(param: string | string[] | undefined): number | null {
  return toId(Array.isArray(param) ? param[0] : param);
}
