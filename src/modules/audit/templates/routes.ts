/**
 * The routes of the templates as strings (task C-APP-AUD-04). The list route is the core's (`core/routes`); the builder's two are here.
 */
import { TEMPLATES_ROUTE } from '../core/routes';

/** The list: /m/audit/templates. */
export const TEMPLATES_LIST_ROUTE = TEMPLATES_ROUTE;

/** A new template: /m/audit/templates/new. */
export const NEW_TEMPLATE_ROUTE = `${TEMPLATES_ROUTE}/new`;

/** The builder of a saved template: /m/audit/templates/7 (the website's `/audit/template_builder?id=7`). */
export function templateRoute(id: number | string): string {
  return `${TEMPLATES_ROUTE}/${String(id)}`;
}

/** The id a builder route names (`[id]`), or null for "new" or anything that is not a whole number. */
export function templateIdOf(param: unknown): number | null {
  if (typeof param !== 'string' && typeof param !== 'number') return null;
  const text = String(param).trim();
  return /^\d+$/.test(text) && Number(text) >= 1 ? Number(text) : null;
}
