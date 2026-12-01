import type { QueryKey } from '@tanstack/react-query';

import { keys } from '@/lib/query';

/**
 * The query keys of the Settings module. Every key starts with "settings" (plan section 9.4), so the manifest's notice
 * handler can refresh the whole module with one prefix and the persister can read the module from the first part.
 *
 *   ['settings', 'overview']                              GET /admin/settings (the top list)
 *   ['settings', 'whatsapp']                              GET /admin/notification-settings/whatsapp (the 30-second answer)
 *   ['settings', 'calendar' | 'security' | 'gate-pass' | 'branding' | 'mobile-menu' | 'scraper']
 *   ['settings', 'gate-pass', 'approver-search', q]       the "Add approver" search
 *
 * The WhatsApp key is shared on purpose: the Notifications screen (D-APP-11) keeps the same status under it, so the top
 * list and that screen show one value.
 */
export const settingsKeys = keys('settings');

export const overviewKey = () => settingsKeys.custom('overview');
export const whatsappKey = () => settingsKeys.custom('whatsapp');
export const calendarKey = () => settingsKeys.custom('calendar');
export const securityKey = () => settingsKeys.custom('security');
export const gatePassKey = () => settingsKeys.custom('gate-pass');
export const brandingKey = () => settingsKeys.custom('branding');
export const mobileMenuKey = () => settingsKeys.custom('mobile-menu');
export const scraperKey = () => settingsKeys.custom('scraper');
export const approverSearchKey = (query: string) => settingsKeys.custom('gate-pass', 'approver-search', query);

/**
 * What a change notice makes stale. A `settings` notice means "some setting changed somewhere", so every mounted query of
 * this module is refreshed, and so is the Feed settings module, which the same notice covers (its keys all start with
 * "feed_settings"). Reads that nobody is looking at stay as they are and refresh when next opened.
 */
export function settingsNoticeKeys(): QueryKey[] {
  return [[...settingsKeys.all()], ['feed_settings']];
}
