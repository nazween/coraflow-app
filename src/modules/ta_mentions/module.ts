import { defineModule } from '@/lib/modules';

import { feedListKey, homeSummaryKey, taBatchKey, taBatchRoot, taKeys } from './keys';

/**
 * Reviews: the TripAdvisor guest mentions (wave C, section 12; parity rows TA-01 to TA-08). A manager logs which staff
 * members guests named in reviews, and everybody sees their own count.
 *
 * The launcher tile needs `ta_mentions.menu` (the right to log and the More-sheet switch). The quick action is for
 * everybody who is signed in (`ta_mentions.access`) and opens My mentions, under the key the website uses for this tile.
 *
 * A change to a batch makes every screen of this module stale: the list, that batch (or every batch when the notice names
 * none), My mentions and its first-paint total, and the recent batches under the log form. It also changes two lists of
 * other modules, so the manifest names their keys (wave-A.md 2.5): the Home summary (the Reviews card and tile are on
 * every Home) and the Feed list (a new batch is a feed card, and a delete takes that card away).
 *
 * Persistence: `persist` is true, so the lists and My mentions can be read without a connection. Logging, editing and
 * deleting are online only and go straight to the server, because a new batch posts to the staff feed: this module has
 * no outbox kind.
 */
export default defineModule({
  id: 'ta_mentions',
  title: 'Reviews',
  icon: 'starbubble',
  group: 'operations',
  order: 36,
  entry: '/m/ta_mentions',
  menuCap: 'ta_mentions.menu',
  keywords: ['tripadvisor', 'mentions', 'guest'],
  persist: true,
  quickAction: { key: 'tripadvisor', cap: 'ta_mentions.access', route: '/m/ta_mentions/mine' },
  onNotice: (notice) => {
    const batch = notice.id === null ? taBatchRoot() : taBatchKey(notice.id);
    return [
      taKeys.custom('batches'),
      batch,
      taKeys.custom('mine'),
      taKeys.custom('current'),
      taKeys.custom('log'),
      homeSummaryKey(),
      feedListKey(),
    ];
  },
  // The website's three pages open the module. They take no parameter, so nothing else is made into a route.
  links: [
    { web: '/tripadvisor-mentions', app: () => '/m/ta_mentions' },
    { web: '/tripadvisor-mentions/my-history', app: () => '/m/ta_mentions/mine' },
    { web: '/tripadvisor-mentions/batches', app: () => '/m/ta_mentions/batches' },
  ],
});
