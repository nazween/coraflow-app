/**
 * Routes of analytics, the activity log and settings. The core already names the two section pages; the settings
 * detail routes belong to this task.
 */
export const ANALYTICS_ROUTE = '/m/audit/analytics';
export const ACTIVITY_LOG_ROUTE = '/m/audit/activity_log';
export const SETTINGS_ROUTE = '/m/audit/settings';
export const LOCATIONS_ROUTE = '/m/audit/settings/locations';
export const AUDIT_SETTINGS_ROUTE = '/m/audit/settings/audit';
export const SYSTEM_SETTINGS_ROUTE = '/m/audit/settings/system';
export const NOTIFICATIONS_ROUTE = '/m/audit/settings/notifications';
export const USERS_ROUTE = '/m/audit/settings/users';
export const EMAIL_TEMPLATES_ROUTE = '/m/audit/settings/email-templates';

export function emailTemplateRoute(id: number | 'new'): string {
  return `/m/audit/settings/email-templates/${id}`;
}

/** A whole number of at least 1, from a route param that may be a list. */
export function routeId(value: string | string[] | undefined): number | null {
  const text = Array.isArray(value) ? value[0] : value;
  if (text === undefined || !/^[1-9]\d*$/.test(text)) return null;
  return Number(text);
}

/** `new` starts a template. Anything else must be a whole number of at least 1, never 0. */
export function emailTemplateId(value: string | string[] | undefined): number | null | 'missing' {
  const text = Array.isArray(value) ? value[0] : value;
  if (text === 'new') return null;
  return routeId(text) ?? 'missing';
}
