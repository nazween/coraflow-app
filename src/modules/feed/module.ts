import type { QueryKey } from '@tanstack/react-query';

import { defineModule } from '@/lib/modules';

import { REACTION_KIND } from './api';
import { POST_DELETE_KIND, POST_UPDATE_KIND } from './compose/api';
import { postDeleteHandler, postUpdateHandler } from './compose/outbox';
import { FEED_REACTIONS_ROOT, HOME_SUMMARY_ROOT, feedKeys } from './keys';
import { reactionHandler } from './reactions';
import { FeedScreen } from './screens/FeedScreen';

/**
 * The Feed tab (wave A plan 3.2). It has a tab and no launcher tile: `menuCap` is the module's own `feed.menu`, a key the server
 * never grants, so the module never reaches the Apps screen.
 *
 * Change notices (wave A plan 4):
 *  - a `post` notice (created, updated, deleted; the id is the post's) makes the list, that post and Home's summary stale;
 *  - a `reaction` notice (the id is the item key) names only the heart-count query, `['feed', 'reactions']`. The server sends
 *    at most one such notice per item per 10 seconds, so the app does not refetch the list for it: the reactions query asks
 *    `GET /feed/reactions` for the keys that are loaded and patches the cached pages.
 * Other modules make the list stale by naming `['feed', 'list']` from their own `onNotice` (trips, events, activities, TripAdvisor
 * mentions, the feed settings: wave A plan 2.5).
 *
 * Three outbox kinds: `reaction` (a heart is a write that is safe to retry: the server takes the wanted state, not a toggle),
 * `post_update` (PATCH /feed/posts/{id}, an edit) and `post_delete` (DELETE /feed/posts/{id}). Edit and delete show their change
 * at once and put it back when the server refuses (task A-APP-21, `compose/outbox.ts`). A new post is not queued: its photos
 * are files in the cache folder, so it is sent straight away with one Idempotency-Key per compose session.
 */
export default defineModule({
  id: 'feed',
  title: 'Feed',
  icon: 'feed',
  group: 'everyday',
  order: 1,
  entry: '/(tabs)/feed',
  menuCap: 'feed.menu',
  tab: { slot: 'feed', component: FeedScreen },
  onNotice: (notice): QueryKey[] => {
    if (notice.entity === 'reaction') return [[...FEED_REACTIONS_ROOT]];
    return [
      feedKeys.list(),
      notice.id === null ? feedKeys.custom('detail') : feedKeys.detail(notice.id),
      [...HOME_SUMMARY_ROOT],
    ];
  },
  outbox: {
    [REACTION_KIND]: reactionHandler,
    [POST_UPDATE_KIND]: postUpdateHandler,
    [POST_DELETE_KIND]: postDeleteHandler,
  },
  persist: true,
});
