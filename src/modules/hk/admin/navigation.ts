import { router } from 'expo-router';

import { isValidYmd } from '@/features/datetime';

import type { StatusFilter } from './schemas';

/**
 * The routes of the housekeeping admin side. The route files are in `src/app/m/hk/admin/`; the links of the manifest (the core's
 * module.ts) already map the website's `/housekeeping/admin` and `/housekeeping/admin/log-status` onto them.
 */
export const ADMIN_ROUTE = '/m/hk/admin';
export const ROOMS_ROUTE = `${ADMIN_ROUTE}/rooms`;
export const ATTENDANTS_ROUTE = `${ADMIN_ROUTE}/attendants`;
/** The Minibar board (C-APP-HK-02's screen); it is one of the dashboard's links. */
export const MINIBAR_ROUTE = '/m/hk/minibar';
export const LOG_STATUS_ROUTE = `${ADMIN_ROUTE}/log-status`;
export const REPORTS_ROUTE = `${ADMIN_ROUTE}/reports`;
export const MINIBAR_REPORTS_ROUTE = `${ADMIN_ROUTE}/minibar-reports`;
export const HOME_ROUTE = '/(tabs)/home';

export function visitRoute(id: number | string): string {
  return `${ADMIN_ROUTE}/visit/${id}`;
}

/** The dashboard of one day; without a date, the service day. */
export function dashboardRoute(date?: string | null): string {
  return date ? `${ADMIN_ROUTE}?date=${date}` : ADMIN_ROUTE;
}

/** The rooms board, opened with a status filter (the dashboard's count cards). */
export function roomsRoute(status?: StatusFilter | null): string {
  return status && status !== 'all' ? `${ROOMS_ROUTE}?status=${status}` : ROOMS_ROUTE;
}

/** Opens a screen of the module. */
export function open(href: string): void {
  router.push(href as never);
}

/** Puts a screen in the place of this one (after a reset, the editor makes way for the dashboard of that day). */
export function replace(href: string): void {
  router.replace(href as never);
}

/** Back where the person came from; with nothing under it (a link or a push), to the Home tab. */
export function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace(HOME_ROUTE as never);
}

/** A real day, "YYYY-MM-DD", from a route param; null for anything else. */
export function dayOf(value: unknown): string | null {
  return typeof value === 'string' && isValidYmd(value) ? value : null;
}

/** The visit's number from a route param, or null when it cannot be one. */
export function visitIdOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : null;
  return typeof value === 'string' && /^[1-9]\d{0,17}$/.test(value) ? Number(value) : null;
}
