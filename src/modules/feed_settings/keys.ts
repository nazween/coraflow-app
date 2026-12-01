import { keys } from '@/lib/query';

/**
 * The query keys of the feed settings module. Every key starts with "feed_settings": the settings module's notice
 * handler (D-APP-10) refreshes them all when a settings notice arrives, and the persister reads the first part to
 * decide what may be written to disk.
 *
 *   ['feed_settings', 'block']                     the whole GET /admin/feed-settings answer
 *   ['feed_settings', 'instagram', 'stats']        GET .../instagram/stats (never persisted)
 *   ['feed_settings', 'google_reviews']            GET .../google-reviews (never persisted)
 */
export const feedSettingsKeys = keys('feed_settings');

export const blockKey = () => feedSettingsKeys.custom('block');
export const instagramStatsKey = () => feedSettingsKeys.custom('instagram', 'stats');
export const googleReviewsKey = () => feedSettingsKeys.custom('google_reviews');
