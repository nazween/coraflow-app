import { keys } from '@/lib/query';

/**
 * Query keys of the Feed module. Every key starts with `feed` (master plan section 9.4):
 *
 *   ['feed', 'list']            the unified feed, paged by cursor (one query; the Staff / Reviews tabs split it on the phone)
 *   ['feed', 'detail', id]      one staff post (the push deep link /m/feed/post/<id>)
 *   ['feed', 'instagram']       the Instagram strip
 *   ['feed', 'reactions']       the heart counts of the loaded cards (GET /feed/reactions). Its fetcher patches the cached
 *                               list and post answers; it does not refetch the list
 *
 * A post id is a number in the key whatever the route gave, so a change notice (which carries a number) and the screen
 * agree on one key. Other modules name `['feed', 'list']` from their own `onNotice` (wave A plan 2.5).
 */
export const feedKeys = keys('feed');

export const FEED_MODULE = 'feed';

/** The root of every list query and of every post query: what the cache patches walk. */
export const FEED_LIST_ROOT = ['feed', 'list'] as const;
export const FEED_DETAIL_ROOT = ['feed', 'detail'] as const;

/** The root of the heart-count query. A reaction notice returns exactly this key. */
export const FEED_REACTIONS_ROOT = ['feed', 'reactions'] as const;

/** The Home summary (wave A plan 2.5): a post notice makes Home's "From the feed" card stale. Named by key, never by import. */
export const HOME_SUMMARY_ROOT = ['home', 'summary'] as const;

export const feedListKey = () => feedKeys.list();
export const feedPostKey = (id: string | number) => feedKeys.detail(id);
export const feedInstagramKey = () => feedKeys.custom('instagram');
export const feedReactionsKey = () => feedKeys.custom('reactions');
