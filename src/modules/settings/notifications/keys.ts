import { keys } from '@/lib/query';

/**
 * The query keys of the Notifications screens. Every key starts with "settings" (plan section 9.4), like the rest of the
 * Settings module, so one prefix refreshes all of it.
 *
 *   ['settings', 'notifications']   GET /admin/notification-settings (channels, gateway, exit pass)
 *   ['settings', 'whatsapp']        GET /admin/notification-settings/whatsapp (the WhatsApp state)
 *
 * The WhatsApp key is shared with the Settings top list on purpose: both keep the same envelope under it, so a fresh answer
 * written by "Check status" or by the pairing poll shows on the list's capsule too, with no second request.
 */
export const settingsKeys = keys('settings');

export const notificationsKey = () => settingsKeys.custom('notifications');
export const whatsappKey = () => settingsKeys.custom('whatsapp');

/**
 * The top list's summary. It is read here only to keep its "Email and WhatsApp on" line right after a save; the list itself
 * owns the query.
 */
export const overviewKey = () => settingsKeys.custom('overview');
