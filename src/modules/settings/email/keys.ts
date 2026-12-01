import { keys } from '@/lib/query';

/**
 * The query keys of the Email authentication screen. Every key starts with "settings" (plan section 9.4), like the rest of
 * the Settings module.
 *
 *   ['settings', 'email-authentication']   GET /admin/settings/email-authentication (the form, no password)
 *   ['settings', 'overview']               the top list's summary; read here only to keep its "host · encryption" line right
 */
export const settingsKeys = keys('settings');

export const mailKey = () => settingsKeys.custom('email-authentication');
export const overviewKey = () => settingsKeys.custom('overview');
